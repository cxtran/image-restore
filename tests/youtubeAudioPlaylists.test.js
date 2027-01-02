const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),express=require('express');
const {createYoutubeAudio}=require('../services/youtubeAudio');
const {createYoutubeAudioPlaylists,validatePlaylist}=require('../services/youtubeAudioPlaylists');
const {createYoutubeAudioRouter}=require('../routes/youtubeAudio');
const id=()=>crypto.randomUUID();
function fixture() {
  const lists=new Map(),jobs=new Map();let serial=Promise.resolve();
  const source=(user=1,count=3)=>{const key=id();jobs.set(key,{id:key,user_id:user,kind:'download',state:'done',config_json:JSON.stringify({format:'mp3',bitrate:192}),result_json:JSON.stringify({items:Array.from({length:count},(_,index)=>({file:index+'.mp3',title:'Track '+index,duration:30}))}),created_at:new Date()});return key;};
  async function query(sql,a=[]) {
    if(sql.startsWith('SELECT id FROM users'))return [[{id:a[0]}]];
    if(sql.startsWith('SELECT * FROM youtube_audio_playlists WHERE id'))return [[...lists.values()].filter(p=>p.id===a[0]&&p.user_id===a[1])];
    if(sql.startsWith('SELECT * FROM youtube_audio_playlists WHERE user_id = ? AND request_key'))return [[...lists.values()].filter(p=>p.user_id===a[0]&&p.request_key===a[1])];
    if(sql.startsWith('SELECT * FROM youtube_audio_playlists WHERE user_id'))return [[...lists.values()].filter(p=>p.user_id===a[0])];
    if(sql.startsWith('SELECT * FROM youtube_audio_jobs WHERE user_id'))return [[...jobs.values()].filter(j=>j.user_id===a[0]&&j.kind==='download'&&j.state==='done'&&(!sql.includes('id IN')||a.slice(1).includes(j.id)))];
    if(sql.startsWith('INSERT INTO youtube_audio_playlists')){lists.set(a[0],{id:a[0],user_id:a[1],request_key:a[2],name:a[3],tracks_json:a[4],revision:1,updated_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE youtube_audio_playlists')){const p=lists.get(a[2]);Object.assign(p,{name:a[0],tracks_json:a[1],revision:p.revision+1,updated_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('DELETE FROM youtube_audio_playlists')){lists.delete(a[0]);return [{affectedRows:1}];}
    throw new Error(sql);
  }
  const db={query,async getConnection(){let release;return {query,async beginTransaction(){const prior=serial;serial=new Promise(r=>release=r);await prior;},async commit(){release?.();},async rollback(){release?.();},release(){}};}};
  const audio=createYoutubeAudio({db});return {db,audio,lists,jobs,source,playlists:createYoutubeAudioPlaylists(audio)};
}
test('playlists create, reload, rename, reorder and remove tracks without duplicating or deleting audio',async()=>{
  const f=fixture(),job=f.source(),request_key=id(),tracks=[{job_id:job,index:2},{job_id:job,index:0}];
  const p=await f.playlists.save(1,{name:' Nhạc buổi tối ',tracks,request_key});assert.equal(p.name,'Nhạc buổi tối');assert.deepEqual(p.tracks,tracks);assert.equal(p.revision,1);
  const reloaded=createYoutubeAudioPlaylists(f.audio);assert.deepEqual((await reloaded.detail(p.id,1)).tracks,tracks);
  const edited=await reloaded.save(1,{name:'Evening favorites',tracks:[tracks[1]],revision:p.revision},p.id);assert.equal(edited.revision,2);assert.deepEqual(edited.tracks,[tracks[1]]);
  assert.equal((await reloaded.list(1))[0].track_count,1);await reloaded.remove(p.id,1,edited.revision);assert.equal(f.lists.size,0);assert.equal(f.jobs.get(job).state,'done');
});
test('empty playlists are valid and long playlists have no arbitrary track cap',async()=>{
  const f=fixture(),empty=await f.playlists.save(1,{name:'New mix',tracks:[],request_key:id()});assert.equal(empty.track_count,0);
  const job=f.source(1,125),tracks=Array.from({length:125},(_,index)=>({job_id:job,index}));
  const p=await f.playlists.save(1,{name:'Long mix',tracks,revision:1},empty.id);assert.equal(p.tracks.length,125);
});
test('creation is idempotent under concurrent lost-response retries',async()=>{
  const f=fixture(),body={name:'Saved once',tracks:[],request_key:id()};
  const results=await Promise.all([f.playlists.save(1,body),f.playlists.save(1,body)]);assert.equal(results[0].id,results[1].id);assert.equal(f.lists.size,1);
  await assert.rejects(f.playlists.save(1,{...body,name:'Different playlist'}),e=>e.status===409);
});
test('ownership, source availability and revisions protect playlist edits and media',async()=>{
  const f=fixture(),mine=f.source(),other=f.source(2),p=await f.playlists.save(1,{name:'Private',tracks:[{job_id:mine,index:0}],request_key:id()});
  await assert.rejects(f.playlists.detail(p.id,2),e=>e.status===404);await assert.rejects(f.playlists.remove(p.id,2,1),e=>e.status===404);assert.deepEqual(await f.playlists.list(2),[]);
  await assert.rejects(f.playlists.save(1,{name:'Wrong owner',tracks:[{job_id:other,index:0}],request_key:id()}),e=>e.status===400);
  await f.playlists.save(1,{name:'Changed',tracks:[],revision:1},p.id);
  await assert.rejects(f.playlists.save(1,{name:'Stale overwrite',tracks:[],revision:1},p.id),e=>e.status===409);await assert.rejects(f.playlists.remove(p.id,1,1),e=>e.status===409);
  assert.equal((await f.playlists.detail(p.id,1)).name,'Changed');
  const q=await f.playlists.save(1,{name:'Still private',tracks:[{job_id:mine,index:1}],request_key:id()});f.jobs.get(mine).state='deleted';
  const detail=await f.playlists.detail(q.id,1);assert.equal(detail.track_count,0);assert.equal(detail.unavailable_count,1);assert.equal(detail.jobs.length,0);assert.equal((await f.playlists.list(1)).find(p=>p.id===q.id).track_count,0);
});
test('playlist input never selects arbitrary paths or unavailable source slots',async()=>{
  const f=fixture(),job=f.source();for(const input of [{name:'',tracks:[]},{name:'x',tracks:'bad'},{name:'x',tracks:[{job_id:'../escape',index:0}]},{name:'x',tracks:[{job_id:job,index:-1}]},{name:'x',tracks:[{job_id:job,index:0},{job_id:job,index:0}]}])assert.throws(()=>validatePlaylist(input));
  await assert.rejects(f.playlists.save(1,{name:'Missing track',tracks:[{job_id:job,index:99}],request_key:id()}),e=>e.status===400);
  assert.equal(f.lists.size,0);
});
test('playlist routes reuse authentication and reject cross-origin changes',async t=>{
  const f=fixture(),app=express();app.use(express.json());app.use('/api',createYoutubeAudioRouter({service:f.audio,auth:(req,res,next)=>{if(!req.headers.authorization)return res.sendStatus(401);req.user={id:1};next();}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const url=`http://127.0.0.1:${server.address().port}/api/playlists`;
  assert.equal((await fetch(url)).status,401);
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test',origin:'https://evil.invalid','Content-Type':'application/json'},body:JSON.stringify({name:'Private',tracks:[],request_key:id()})})).status,403);
  const result=await fetch(url,{method:'POST',headers:{authorization:'test','Content-Type':'application/json'},body:JSON.stringify({name:'Private',tracks:[],request_key:id()})});assert.equal(result.status,201);const playlist=await result.json();assert.equal((await fetch(url+'/'+playlist.id,{headers:{authorization:'test'}})).status,200);
});
