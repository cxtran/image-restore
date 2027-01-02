const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const express=require('express');
const {youtubeUrl,config}=require('../utils/youtubeAudio');
const {createYoutubeAudio}=require('../services/youtubeAudio');
const {createYoutubeAudioWorker,runProcessor}=require('../services/youtubeAudioWorker');
const {createYoutubeAudioRouter}=require('../routes/youtubeAudio');
const id=()=>crypto.randomUUID();
const body=(overrides={})=>({url:'https://music.youtube.com/watch?v=abcdefghijk',consent:true,request_key:id(),...overrides});
function database() {
  const rows=new Map();let serial=Promise.resolve();
  async function query(sql,a=[]) {
    if(sql.startsWith('SELECT id FROM users'))return [[{id:a[0]}]];
    if(sql.startsWith('SELECT * FROM youtube_audio_jobs WHERE id'))return [[...rows.values()].filter(r=>r.id===a[0]&&r.user_id===a[1])];
    if(sql.startsWith('SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND request_key'))return [[...rows.values()].filter(r=>r.user_id===a[0]&&r.request_key===a[1])];
    if(sql.startsWith("SELECT * FROM youtube_audio_jobs WHERE user_id = ? AND state <> 'deleted'"))return [[...rows.values()].filter(r=>r.user_id===a[0]&&r.state!=='deleted'&&(!a[1]||r.created_at<a[1]||r.created_at.valueOf()===a[1].valueOf()&&r.id<a[3])).sort((x,y)=>y.created_at-x.created_at||y.id.localeCompare(x.id)).slice(0,50)];
    if(sql.includes('SUM(stored_bytes)')||sql.includes('SUM(state IN')) {
      const mine=[...rows.values()].filter(r=>r.user_id===a[0]);
      return [[{bytes:mine.reduce((n,r)=>n+Number(r.stored_bytes||0),0),active:mine.filter(r=>['queued','running','cancelling'].includes(r.state)).length,hourly:mine.length}]];
    }
    if(sql.startsWith('INSERT INTO youtube_audio_jobs')){rows.set(a[0],{id:a[0],user_id:a[1],request_key:a[2],kind:a[3],config_json:a[4],reserved_bytes:a[5],stored_bytes:0,state:'queued',created_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('SELECT state'))return [[rows.get(a[0])].filter(Boolean)];
    if(sql.includes("SET progress_json")){const r=rows.get(a[1]);if(r?.state==='running')r.progress_json=a[0];return [{affectedRows:1}];}
    if(sql.includes("SET state = 'done'")){const r=rows.get(a[3]);if(r.state!=='running')return [{affectedRows:0}];Object.assign(r,{state:'done',result_json:a[0],stored_bytes:a[1],reserved_bytes:0,progress_json:a[2]});return [{affectedRows:1}];}
    if(sql.includes("state = IF(state = 'cancelling'")){const r=rows.get(a[1]);Object.assign(r,{state:r.state==='cancelling'?'cancelled':'failed',error:a[0],reserved_bytes:0,stored_bytes:0});return [{affectedRows:1}];}
    if(sql.includes('SET reserved_bytes = IF')){const r=rows.get(a[0]);if(['queued','running'].includes(r.state)){if(r.state==='queued')r.reserved_bytes=0;r.state=r.state==='queued'?'cancelled':'cancelling';}return [{affectedRows:1}];}
    if(sql.includes("SET state = 'queued'")){const r=rows.get(a[1]);if(r?.user_id!==a[2]||!['failed','cancelled'].includes(r.state))return [{affectedRows:0}];Object.assign(r,{state:'queued',config_json:a[0],result_json:null,progress_json:null,error:null,reserved_bytes:0,stored_bytes:0,consent_at:new Date()});return [{affectedRows:1}];}
    if(sql.includes("SET state = 'deleted'")){Object.assign(rows.get(a[0]),{state:'deleted',stored_bytes:0,result_json:null});return [{affectedRows:1}];}
    throw new Error('Unhandled SQL '+sql);
  }
  return {rows,query,async getConnection(){let release;return {query,async beginTransaction(){const prior=serial;serial=new Promise(r=>{release=r;});await prior;},async commit(){release?.();},async rollback(){release?.();},release(){}};}};
}
test('canonicalizes supported URLs and rejects hostile URLs before extraction',()=>{
  for(const u of ['https://youtu.be/abcdefghijk?t=3','https://music.youtube.com/watch?v=abcdefghijk&list=PL0123456789','https://youtube.com/shorts/abcdefghijk'])assert.equal(youtubeUrl(u),'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(youtubeUrl('https://youtube.com/playlist?list=PL0123456789'),'https://www.youtube.com/playlist?list=PL0123456789');
  for(const u of ['http://youtube.com/watch?v=abcdefghijk','https://youtube.com.evil.org/watch?v=abcdefghijk','https://youtube.com@127.0.0.1/watch?v=abcdefghijk','https://127.0.0.1/','file:///etc/passwd','--exec calc','https://youtu.be/abc','https://youtube.com/watch?v=abc%26calc','https://youtube.com:444/watch?v=abcdefghijk','https://youtube.com/redirect?q=http://localhost'])assert.throws(()=>youtubeUrl(u));
});
test('requires explicit permission and validates all output settings',()=>{
  for(const consent of [undefined,false,'true',1])assert.throws(()=>config(body({consent})));
  for(const format of ['mp3','wav','flac','m4a','opus'])for(const bitrate of [128,192,256,320])assert.equal(config(body({format,bitrate})).format,format);
  assert.throws(()=>config(body({format:'mp3; calc'})));assert.throws(()=>config(body({bitrate:123})));assert.ok(config(body()).consent_at);
});
test('enqueue is idempotent and serializes concurrent requests without byte reservations',async()=>{
  const db=database(),s=createYoutubeAudio({db}),input=body();
  const a=await s.enqueue(1,input),b=await s.enqueue(1,input);assert.equal(a.id,b.id);assert.equal(db.rows.size,1);
  await assert.rejects(s.enqueue(1,{...input,format:'flac'}),e=>e.status===409);
  const results=await Promise.allSettled(Array.from({length:4},()=>s.enqueue(1,body())));
  assert.equal(results.filter(r=>r.status==='fulfilled').length,2);
  assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===429).length,2);
  assert.equal([...db.rows.values()].reduce((n,r)=>n+r.reserved_bytes,0),0);
  await assert.rejects(s.job(a.id,2),e=>e.status===404);
});
test('storage is uncapped; cancellation and retry preserve ownership and renew consent',async()=>{
  const db=database(),s=createYoutubeAudio({db}),a=await s.enqueue(1,body());
  db.rows.get(a.id).state='done';db.rows.get(a.id).reserved_bytes=0;db.rows.get(a.id).stored_bytes=10*1024**3;
  await s.enqueue(1,body());const listing=await s.list(1);assert.equal(listing.usage.quota,null);assert.equal(listing.usage.retention_days,null);assert.equal(listing.usage.bytes,10*1024**3);
  const inspect=await s.enqueue(1,body({kind:'inspect'}));await s.cancel(inspect.id,1);assert.equal(db.rows.get(inspect.id).state,'cancelled');
  await assert.rejects(s.retry(inspect.id,2,body()),e=>e.status===404);
  await assert.rejects(s.retry(inspect.id,1,{request_key:id()}),e=>e.status===400);
  const retry=await s.retry(inspect.id,1,{consent:true});assert.equal(retry.id,inspect.id);assert.equal(retry.state,'queued');assert.equal(db.rows.size,3);
});

test('retry resets the existing task without duplicates and serializes competing retries',async()=>{
  const db=database(),s=createYoutubeAudio({db}),a=await s.enqueue(1,body());const row=db.rows.get(a.id),created=row.created_at,key=row.request_key;
  Object.assign(row,{state:'failed',error:'Old failure',progress_json:'{"percent":80}',result_json:'{"items":[]}',stored_bytes:123,reserved_bytes:456});
  const results=await Promise.allSettled([s.retry(a.id,1,{consent:true}),s.retry(a.id,1,{consent:true})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected'&&r.reason.status===409).length,1);
  assert.equal(db.rows.size,1);assert.equal(row.id,a.id);assert.equal(row.created_at,created);assert.equal(row.request_key,key);
  for(const field of ['error','progress_json','result_json'])assert.equal(row[field],null);
  assert.equal(row.stored_bytes,0);assert.equal(row.reserved_bytes,0);assert.ok(row.consent_at);assert.equal((await s.list(1)).jobs.length,1);
  for(const state of ['running','cancelling','done','deleted']){row.state=state;await assert.rejects(s.retry(a.id,1,{consent:true}),e=>e.status===409);assert.equal(row.state,state);}
  row.state='cancelled';await s.retry(a.id,1,{consent:true});assert.equal(row.state,'queued');
});

test('retry respects active worker slots without creating another row',async()=>{
  const db=database(),s=createYoutubeAudio({db}),a=await s.enqueue(1,body());await s.cancel(a.id,1);
  for(let i=0;i<3;i++)await s.enqueue(1,body());
  await assert.rejects(s.retry(a.id,1,{consent:true}),e=>e.status===429);assert.equal(db.rows.get(a.id).state,'cancelled');assert.equal(db.rows.size,4);
});
test('queued and running cancellation remain available without reserving storage',async()=>{
  const db=database(),s=createYoutubeAudio({db}),a=await s.enqueue(1,body());await s.cancel(a.id,1);assert.equal(db.rows.get(a.id).reserved_bytes,0);
  const b=await s.enqueue(1,body());db.rows.get(b.id).state='running';await s.cancel(b.id,1);assert.equal(db.rows.get(b.id).state,'cancelling');assert.equal(db.rows.get(b.id).reserved_bytes,0);
});
test('deleted tasks stay out of owner history after reloading and do not consume a history page',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const db=database(),s=createYoutubeAudio({db,root});
  for(let i=0;i<60;i++){const key=id();db.rows.set(key,{id:key,user_id:1,state:i<20?'deleted':'done',kind:'download',config_json:JSON.stringify(config(body())),stored_bytes:0,reserved_bytes:0,created_at:new Date(Date.now()+i*1000)});}
  const other=id();db.rows.set(other,{id:other,user_id:2,state:'done',created_at:new Date()});
  const before=await s.list(1);assert.equal(before.jobs.length,40);assert.equal(before.next,null);assert.ok(before.jobs.every(j=>j.state!=='deleted'&&j.id!==other));
  await s.remove(before.jobs[0].id,1);const reload=createYoutubeAudio({db,root});const after=await reload.list(1);
  assert.equal(after.jobs.length,39);assert.ok(!after.jobs.some(j=>j.id===before.jobs[0].id));assert.equal(db.rows.get(before.jobs[0].id).state,'deleted');
  // A deleted row remains a valid owner-scoped cursor, without being listed itself.
  const older=await reload.list(1,before.jobs[0].id);assert.equal(older.jobs.length,39);await assert.rejects(reload.list(2,before.jobs[0].id),e=>e.status===404);
});
test('worker publishes validated outputs, supports private playback and cleans temporary files',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const db=database(),s=createYoutubeAudio({db,root}),a=await s.enqueue(1,body());const row=db.rows.get(a.id);row.state='running';
  const worker=createYoutubeAudioWorker(s,{processor:async(c,work)=>{await fs.writeFile(path.join(work,'0.mp3'),'test');await fs.writeFile(path.join(work,'source.webm'),'temporary');return {items:[{file:'0.mp3',title:'Safe'}]};}});
  await worker.processJob(db,row);assert.equal(row.state,'done');assert.equal(row.reserved_bytes,0);assert.equal(row.stored_bytes,4);
  assert.deepEqual(await fs.readdir(s.directory(row.id)),['0.mp3']);await assert.rejects(fs.stat(path.join(root,'.work',row.id)));
  assert.equal((await s.file(row.id,1,0)).item.title,'Safe');await assert.rejects(s.file(row.id,2,0),e=>e.status===404);await assert.rejects(s.file(row.id,1,'../0'));
  await s.remove(row.id,1);assert.equal(row.state,'deleted');assert.equal(row.stored_bytes,0);await assert.rejects(fs.stat(s.directory(row.id)));
});
test('worker publishes playlists beyond 20 tracks and serves indices beyond 99 without a job timeout',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const db=database(),s=createYoutubeAudio({db,root}),a=await s.enqueue(1,body());const row=db.rows.get(a.id);row.state='running';
  const worker=createYoutubeAudioWorker(s,{processor:async(c,work,options)=>{assert.equal(options.timeout,0);const items=[];for(let i=0;i<125;i++){const file=`${i}.mp3`;await fs.writeFile(path.join(work,file),'test');items.push({file,title:'Offline fixture'});}return {items};}});
  await worker.processJob(db,row);assert.equal(row.state,'done');assert.equal(row.stored_bytes,500);assert.equal((await s.file(row.id,1,124)).item.file,'124.mp3');await assert.rejects(s.file(row.id,1,'9007199254740992'),e=>e.status===404);await assert.rejects(s.file(row.id,1,'../124'),e=>e.status===404);
});
test('failed, cancelled and malformed processing leave no partial audio',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  for(const mode of ['failure','cancel','traversal']){
    const db=database(),s=createYoutubeAudio({db,root}),a=await s.enqueue(1,body()),row=db.rows.get(a.id);row.state='running';
    const worker=createYoutubeAudioWorker(s,{processor:async(c,work)=>{await fs.writeFile(path.join(work,'0.mp3'),'partial');if(mode==='cancel')row.state='cancelling';if(mode==='failure')throw new Error('Test failure');return {items:[{file:mode==='traversal'?'../0.mp3':'0.mp3'}]};}});
    await worker.processJob(db,row);assert.equal(row.state,mode==='cancel'?'cancelled':'failed');assert.equal(row.reserved_bytes,0);await assert.rejects(fs.stat(s.directory(row.id)));await assert.rejects(fs.stat(path.join(root,'.work',row.id)));
  }
});
test('startup cleanup retains completed files regardless of age while removing orphan/crash storage',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const valid=id(),orphan=id(),failed=id(),expired=id(),removed=[];
  for(const name of [valid,orphan,failed,expired,'.work']){await fs.mkdir(path.join(root,name));await fs.writeFile(path.join(root,name,'partial'),'test');}
  const service={root,directory:name=>path.join(root,name),async remove(job,user){removed.push([job,user]);await fs.rm(path.join(root,job),{recursive:true,force:true});}};
  const conn={async query(sql,a){if(sql.startsWith('SELECT state'))return [[(a[0]===valid||a[0]===expired)?{state:'done'}:a[0]===failed?{state:'failed'}:null].filter(Boolean)];throw new Error(sql);}};
  const worker=createYoutubeAudioWorker(service);await worker.cleanup(conn);
  assert.deepEqual(removed,[]);assert.deepEqual(new Set(await fs.readdir(root)),new Set([valid,expired]));
});
test('API studio import checks project ownership and consent before reading audio',async t=>{
  let checked=false,read=false;
  const service={root:os.tmpdir(),async file(){read=true;throw new Error('Should not read an unauthorized file');}};
  const studio={async project(){checked=true;throw Object.assign(new Error('Project not found.'),{status:404});}};
  const app=express();app.use(express.json());app.use('/api',createYoutubeAudioRouter({service,studio,auth:(req,res,next)=>{req.user={id:7};next();}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const url=`http://127.0.0.1:${server.address().port}/api/${id()}/import`;
  const post=data=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal((await post({project_id:id(),index:0})).status,400);assert.equal(checked,false);assert.equal(read,false);
  assert.equal((await post({project_id:id(),index:0,consent:true})).status,404);assert.equal(checked,true);assert.equal(read,false);
});
test('API enforces authentication, origin, permission and owner-scoped file access',async t=>{
  const seen=[];const service={root:os.tmpdir(),enqueue:async(u,b)=>{seen.push(u);config(b);return {id:id()};},file:async(id,user)=>{throw Object.assign(new Error('Audio not found.'),{status:404});}};
  const app=express();app.use(express.json());app.use('/api',createYoutubeAudioRouter({service,auth:(req,res,next)=>{if(req.headers.authorization!=='test')return res.sendStatus(401);req.user={id:7};next();}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));const url=`http://127.0.0.1:${server.address().port}/api`;
  assert.equal((await fetch(url,{method:'POST'})).status,401);
  const caps=await (await fetch(url+'/status',{headers:{authorization:'test'}})).json();for(const key of ['max_items','max_seconds','max_file_bytes','storage_quota_bytes','retention_days'])assert.equal(caps[key],null);
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test',origin:'https://evil.invalid','Content-Type':'application/json'},body:JSON.stringify(body())})).status,403);
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test','Content-Type':'application/json'},body:JSON.stringify(body({consent:false}))})).status,400);
  assert.equal((await fetch(url,{method:'POST',headers:{authorization:'test','Content-Type':'application/json'},body:JSON.stringify(body())})).status,202);
  assert.equal((await fetch(url+'/'+id()+'/files/0',{headers:{authorization:'test'}})).status,404);assert.deepEqual(seen,[7,7]);
});
test('subprocess transport parses progress and result; abort terminates its process',async t=>{
  // A local fixture process exercises transport without network requests or downloading media.
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'photokia-yta-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  // Use Python for the protocol fixture when available.
  const {spawnSync}=require('child_process');const python=process.env.YOUTUBE_AUDIO_PYTHON||'python';if(spawnSync(python,['--version']).status!==0){t.skip('Python not installed');return;}
  const fixture=path.join(root,'fixture.py');await fs.writeFile(fixture,"import json\nprint(json.dumps({'event':'progress','stage':'converting','percent':50}),flush=True)\nprint(json.dumps({'event':'result','items':[{'title':'test'}]}),flush=True)\n");
  const progress=[];const result=await runProcessor({},root,{python,script:fixture,onProgress:p=>progress.push(p)});assert.equal(result.items[0].title,'test');assert.equal(progress[0].percent,50);
  await fs.writeFile(fixture,'import time\ntime.sleep(30)\n');const controller=new AbortController();const pending=runProcessor({},root,{python,script:fixture,signal:controller.signal});setTimeout(()=>controller.abort(),100);await assert.rejects(pending,/cancelled/);
  await fs.writeFile(fixture,"import json,sys\nprint(json.dumps({'event':'error','message':'YouTube denied access to this media (HTTP 403).','code':'YOUTUBE_ACCESS_DENIED','stage':'downloading','exception':'DownloadError'}),flush=True)\nsys.exit(1)\n");
  await assert.rejects(runProcessor({},root,{python,script:fixture}),e=>e.code==='YOUTUBE_ACCESS_DENIED'&&e.stage==='downloading'&&e.exception==='DownloadError'&&/403/.test(e.message));
});
