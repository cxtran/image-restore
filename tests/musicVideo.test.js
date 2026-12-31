const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs/promises');
const {Readable}=require('node:stream');
const {emptyProject,validateProject,parseLyrics,planStoryboard,parseDirectorResult}=require('../utils/musicVideoProject');
const {generationSettings,buildMusicVideoWorkflow,validateGraph}=require('../utils/musicVideoWorkflow');
const {createMusicVideoStudio}=require('../services/musicVideoStudio');
const {createMusicVideoMedia}=require('../services/musicVideoMedia');
const {run}=require('../utils/videoMedia');
const id=()=>crypto.randomUUID();
function memoryDatabase(){
  const projects=new Map(),assets=new Map(),jobs=new Map();let serial=Promise.resolve();
  async function query(sql,args=[]){
    if(sql.startsWith('SELECT GET_LOCK'))return [[{acquired:1}]];
    if(sql.startsWith('SELECT RELEASE_LOCK'))return [[{released:1}]];
    if(sql==='SELECT id FROM users WHERE id = ? FOR UPDATE')return [[{id:args[0]}]];
    if(sql.startsWith('INSERT INTO music_video_projects')){projects.set(args[0],{id:args[0],user_id:args[1],name:args[2],config_json:args[3],revision:1,archived:false,updated_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('INSERT INTO music_video_assets')){assets.set(args[0],{id:args[0],project_id:args[1],user_id:args[2],kind:args[3],name:args[4],extension:args[5],metadata_json:args[6]});return [{affectedRows:1}];}
    if(sql.startsWith('INSERT INTO music_video_jobs')){
      if([...jobs.values()].some(j=>j.user_id===args[2]&&j.request_key===args[3]))throw Object.assign(new Error('duplicate'),{code:'ER_DUP_ENTRY'});
      jobs.set(args[0],{id:args[0],project_id:args[1],user_id:args[2],request_key:args[3],kind:args[4],scene_id:args[5],config_json:args[6],state:sql.includes("'done'")?'done':'pending',result_json:args[7]||null,created_at:new Date()});return [{affectedRows:1}];
    }
    if(sql.startsWith('SELECT')) {
      const table=sql.includes('FROM music_video_projects')?projects:sql.includes('FROM music_video_assets')?assets:jobs;
      let rows=[...table.values()];
      if(sql.includes('WHERE id = ? AND project_id = ? AND user_id = ?'))rows=rows.filter(r=>r.id===args[0]&&r.project_id===args[1]&&r.user_id===args[2]);
      else if(sql.includes('WHERE id = ? AND user_id = ?'))rows=rows.filter(r=>r.id===args[0]&&r.user_id===args[1]);
      else if(sql.includes('WHERE user_id = ? AND request_key = ?'))rows=rows.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);
      else if(sql.includes('WHERE project_id = ? AND user_id = ?'))rows=rows.filter(r=>r.project_id===args[0]&&r.user_id===args[1]);
      else if(sql.includes('WHERE user_id = ?'))rows=rows.filter(r=>r.user_id===args[0]);
      if(sql.includes('state IN'))rows=rows.filter(r=>['pending','queued','submitting','running','cancelling'].includes(r.state));
      if(sql.includes('COUNT(*)'))return [[{count:rows.length}]];
      return [rows.map(r=>structuredClone(r))];
    }
    if(sql.startsWith('UPDATE music_video_projects')){
      const p=projects.get(args[3]);if(!p||p.user_id!==args[4]||p.revision!==args[5])return [{affectedRows:0}];
      Object.assign(p,{name:args[0],config_json:args[1],archived:args[2],revision:p.revision+1});return [{affectedRows:1}];
    }
    if(sql.startsWith('UPDATE music_video_assets')){const a=assets.get(args[1]);if(a&&a.project_id===args[2]&&a.user_id===args[3])a.metadata_json=args[0];return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE music_video_jobs')){
      const withData=/(config_json|result_json|progress_json|error) = \?/.test(sql),j=jobs.get(args[withData?1:0]);if(!j)return [{affectedRows:0}];
      if(sql.includes("AND state = 'pending'")&&j.state!=='pending'||sql.includes("AND state = 'submitting'")&&j.state!=='submitting')return [{affectedRows:0}];
      if(sql.includes('progress_json ='))j.progress_json=args[0];
      else if(sql.includes("CASE WHEN state = 'pending'"))j.state=j.state==='pending'?'cancelled':'cancelling';
      else if(sql.includes("state = 'done'")){j.state='done';j.result_json=args[0];}
      else if(sql.includes("state = 'submitting'")){j.state='submitting';j.submitted_at=new Date();}
      else if(sql.includes("state = 'cancelled'"))j.state='cancelled';
      else if(sql.includes("state = 'queued'"))j.state='queued';
      else if(sql.includes("state = 'running'"))j.state='running';
      else if(sql.includes("state = 'failed'")){j.state='failed';j.error=args[0];}
      return [{affectedRows:1}];
    }
    if(sql.startsWith('DELETE FROM music_video_projects')){projects.delete(args[0]);for(const [key,a]of assets)if(a.project_id===args[0])assets.delete(key);for(const [key,j]of jobs)if(j.project_id===args[0])jobs.delete(key);return [{affectedRows:1}];}
    throw new Error('Unhandled fixture SQL: '+sql);
  }
  return {query,projects,assets,jobs,getConnection:async()=>{let release;return {query,beginTransaction:async()=>{const previous=serial;serial=new Promise(r=>release=r);await previous;},commit:async()=>release?.(),rollback:async()=>release?.(),release:()=>release?.()};}};
}
function schemas(graph){const info={};for(const n of Object.values(graph)){info[n.class_type]||={input:{required:{}},output:['*','*','*']};for(const [key,v]of Object.entries(n.inputs))info[n.class_type].input.required[key]=[Array.isArray(v)?'*':typeof v==='number'?'FLOAT':'STRING',{}];}return info;}
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'music-video-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const db=memoryDatabase(),submitted=[],cancelled=[];
  const settings={type:'scenery',width:512,height:288,frames:33,seed:1,steps:20,cfg:3.5,shift:5,fps:16,prompt:'A lake',start:0,seconds:2};
  const info=Object.assign(schemas(buildMusicVideoWorkflow(settings,'check')),schemas(buildMusicVideoWorkflow({type:'transcription',model:'whisper-medium',language:'en'},'check',{audio:'check.wav'}))),state={busy:false,complete:false,ambiguous:false},video=Buffer.from('fake-download');
  const client={get:async(url)=>{if(url==='/object_info')return {data:info};if(url==='/queue')return {data:state.busy?{queue_running:[[0,'someone-else',{}]]}:state.complete?{queue_running:[],queue_pending:[]}:{queue_running:submitted.map(p=>[0,p.prompt_id,p.prompt]),queue_pending:[]}};
    if(url.startsWith('/history/')){const key=url.split('/').at(-1);return {data:state.complete&&submitted.some(p=>p.prompt_id===key)?{[key]:{status:{completed:true},outputs:state.outputs||{'19':{images:[{filename:'test.mp4',type:'output'}]}}}}:{}};}
    if(url==='/view')return {data:Readable.from([video])};throw new Error(url);},post:async(url,body)=>{if(url==='/upload/image')return {data:{name:'uploaded.wav'}};assert.equal(url,'/prompt');submitted.push(body);if(state.ambiguous)throw Object.assign(new Error('lost response'),{isAxiosError:true});return {data:{prompt_id:body.prompt_id}};}};
  const media={available:async()=>true,inspect:async()=>({duration:2.0625,streams:[{codec_type:'video',width:512,height:288}]}),audio:async()=>({duration:2,waveform:[0],channels:1,sample_rate:44100})};
  const studio=createMusicVideoStudio({db,root,client,media,cancel:{cancel:async key=>{cancelled.push(key);submitted.splice(0,submitted.length);return true;}}});t.after(()=>studio.stop());
  return {studio,db,state,submitted,cancelled,root};
}
test('music video project validation preserves Unicode and rejects invalid timings, references and enum values',()=>{
  const p=emptyProject('Ký ức mùa thu');assert.equal(validateProject(p).name,'Ký ức mùa thu');p.characters=[{id:id(),name:'Người hát',references:[]}];
  p.scenes=[{id:id(),name:'Cửa sổ',start:0,end:4,type:'singing',character:p.characters[0].id}];assert.equal(validateProject(p).scenes[0].name,'Cửa sổ');
  p.scenes[0].end=Infinity;assert.throws(()=>validateProject(p));p.scenes[0].end=4;p.scenes[0].reference='../secret';assert.throws(()=>validateProject(p));p.scenes[0].reference=null;p.settings.fps=1000;assert.throws(()=>validateProject(p));
});
test('music video synchronized lyric imports preserve Vietnamese, multiple LRC timestamps and reject out-of-song cues',()=>{
  const cues=parseLyrics('[00:01.00][00:03.00]Ký ức\n[00:05.00]Mùa thu',8);assert.equal(cues.length,3);assert.equal(cues[0].text,'Ký ức');assert.equal(cues[0].end,3);
  assert.deepEqual(parseLyrics('1\n00:00:01,000 --> 00:00:03,500\nÁo dài trắng\n',5,'srt'),[{start:1,end:3.5,text:'Áo dài trắng'}]);
  assert.throws(()=>parseLyrics('[00:20.00]Outside',10));assert.throws(()=>parseLyrics('No timing',10));
});
test('timing-based storyboard covers the entire song with varied bounded shots and assigns singing only to lyric ranges',()=>{
  const p=emptyProject('Test');p.direction='Rain beside a wooden window';p.characters=[{id:id()}];p.lyrics=[{start:4,end:9,text:'Memory'}];
  const scenes=planStoryboard(p,17);assert.equal(scenes[0].start,0);assert.equal(scenes.at(-1).end,17);for(let i=1;i<scenes.length;i++)assert.equal(scenes[i].start,scenes[i-1].end);
  assert.ok(scenes.some(s=>s.type==='singing'));assert.ok(scenes.every(s=>s.end-s.start<=5));assert.ok(new Set(scenes.map(s=>s.end-s.start)).size>1);
});
test('music video workflows trim singing audio at the master offset and preserve dual-expert sequencing',()=>{
  const s=generationSettings({type:'singing',start:12.35,end:15.8,prompt:'Singing',quality:'standard'},{}),g=buildMusicVideoWorkflow(s,'test',{image:'person.png',audio:'vocals.wav'});
  assert.equal(g['11'].inputs.start_index,12.35);assert.equal(g['9'].inputs.audio[0],'11');assert.equal(g['12'].inputs.audio_encoder_output[0],'9');assert.equal(s.frames%4,1);
  const dual=buildMusicVideoWorkflow({...s,type:'cinematic'},'test',{image:'person.png'});assert.equal(dual['16'].inputs.add_noise,'enable');assert.equal(dual['17'].inputs.start_at_step,10);assert.deepEqual(dual['17'].inputs.latent_image,['16',0]);
  assert.throws(()=>generationSettings({type:'singing',start:0,end:8},{}));assert.throws(()=>generationSettings({type:'draft',start:0,end:2},{width:1280,height:720}));
});
test('schema checks reject missing dependencies and invalid graph connections before queue submission',()=>{
  const s={type:'singing',width:512,height:288,frames:33,seed:1,steps:20,cfg:6,shift:5,fps:16,prompt:'Test',start:0,seconds:2},g=buildMusicVideoWorkflow(s,'test',{image:'ref.png',audio:'audio.wav'}),info=schemas(g);
  assert.deepEqual(validateGraph(g,info),[]);delete info.AudioEncoderLoader;assert.ok(validateGraph(g,info).some(e=>e.includes('AudioEncoderLoader')));g['9'].inputs.audio=['not-a-node',0];assert.ok(validateGraph(g,info).some(e=>e.includes('Invalid link')));
});
test('AI director results retain exact scene times and reject truncation, reordering and invented extra scenes',()=>{
  const scenes=[{id:id(),start:1.25,end:4.8,type:'cinematic'}],row={index:1,prompt:'Walking beside the lake',camera:'Tracking shot',lighting:'Golden hour',emotion:'Nostalgic',location:'A quiet Vietnamese lake'};
  const result=parseDirectorResult(JSON.stringify({scenes:[row]}),scenes);assert.equal(result[0].start,1.25);assert.equal(result[0].end,4.8);assert.equal(result[0].id,scenes[0].id);
  assert.throws(()=>parseDirectorResult('{incomplete',scenes));assert.throws(()=>parseDirectorResult(JSON.stringify({scenes:[{...row,index:2}]}),scenes));assert.throws(()=>parseDirectorResult(JSON.stringify({scenes:[row,row]}),scenes));
});
test('local transcription returns reviewable timed lyrics without overwriting the saved lyric track',async t=>{
  const {studio,state}=await fixture(t),p=await studio.create(10,'Song'),bytes=Buffer.alloc(44);bytes.write('RIFF');bytes.write('WAVE',8);
  const a=await studio.upload(p.id,10,{originalname:'song.wav',buffer:bytes},'true');p.config.soundtrack=a.id;await studio.save(p.id,10,p.config,p.revision);
  await assert.rejects(studio.enqueue(p.id,10,{kind:'transcription',language:'en',model:'vietlyrics-large-v2',request_key:id(),consent:true}),e=>e.status===422);
  const j=await studio.enqueue(p.id,10,{kind:'transcription',language:'en',model:'whisper-medium',request_key:id(),consent:true});await studio.tick();state.complete=true;state.outputs={'19':{text:[JSON.stringify({segments:[{start:.2,end:1.8,text:'Ký ức mùa thu',review:true}],language:'vi'})]}};await studio.tick();
  const result=await studio.detail(p.id,10);assert.equal(result.config.lyrics.length,0);assert.equal(result.jobs[0].id,j.id);assert.equal(result.jobs[0].result.lyrics[0].text,'Ký ức mùa thu');assert.equal(result.jobs[0].result.review_required,true);
});
test('project persistence isolates users, refuses stale revisions and cannot turn user data into disk paths',async t=>{
  const {studio}=await fixture(t),p=await studio.create(10,'My film');await assert.rejects(studio.detail(p.id,20),e=>e.status===404);
  const next=await studio.save(p.id,10,{...p.config,name:'Kỷ niệm'},p.revision);assert.equal(next.revision,2);await assert.rejects(studio.save(p.id,10,p.config,1),e=>e.status===409);
  await assert.rejects(studio.asset('../secret',p.id,10),e=>e.status===404);await assert.rejects(studio.project('../secret',10),e=>e.status===404);
  assert.throws(()=>studio.assetPath({id:id(),project_id:'../outside',extension:'mp4'}));
});
test('persistent scene jobs survive a lost response and a new service instance without duplicate submission',async t=>{
  const {studio,db,state,submitted,root}=await fixture(t),p=await studio.create(10,'Film');p.config.scenes=[{id:id(),name:'Lake',type:'scenery',start:0,end:2,prompt:'A quiet lake'}];await studio.save(p.id,10,p.config,p.revision);
  const body={kind:'scene',scene_id:p.config.scenes[0].id,request_key:id(),consent:true,settings:{width:512,height:288}},j=await studio.enqueue(p.id,10,body);assert.equal((await studio.enqueue(p.id,10,body)).id,j.id);
  state.ambiguous=true;await studio.tick();assert.equal(submitted.length,1);assert.equal(db.jobs.get(j.id).state,'submitting');await studio.tick();assert.equal(submitted.length,1);
  state.complete=true;await studio.tick();assert.equal(db.jobs.get(j.id).state,'done');const result=await studio.detail(p.id,10);assert.equal(result.assets.length,1);assert.equal(result.jobs[0].result.source_start,0);
  const resumed=createMusicVideoStudio({db,root,client:{}});assert.equal((await resumed.detail(p.id,10)).jobs[0].state,'done');await assert.rejects(resumed.detail(p.id,20),e=>e.status===404);
});
test('GPU dispatch waits for the existing ComfyUI queue and cancellation never interrupts another prompt',async t=>{
  const {studio,state,submitted,cancelled}=await fixture(t),p=await studio.create(10,'Film');p.config.scenes=[{id:id(),name:'Lake',type:'scenery',start:0,end:2,prompt:'Lake'}];await studio.save(p.id,10,p.config,p.revision);
  const j=await studio.enqueue(p.id,10,{scene_id:p.config.scenes[0].id,request_key:id(),consent:true});state.busy=true;await studio.tick();assert.equal(submitted.length,0);
  await assert.rejects(studio.cancelJob(p.id,20,j.id),e=>e.status===404);state.busy=false;await studio.tick();await studio.cancelJob(p.id,10,j.id);await studio.tick();assert.deepEqual(cancelled,[j.id]);assert.equal((await studio.job(j.id,p.id,10)).state,'cancelled');
});
test('duplicating a project copies private media and rewrites approved clip IDs without touching the original',async t=>{
  const {studio,state}=await fixture(t),p=await studio.create(10,'Original');p.config.scenes=[{id:id(),name:'Lake',type:'scenery',start:0,end:2,prompt:'Lake'}];await studio.save(p.id,10,p.config,p.revision);
  const j=await studio.enqueue(p.id,10,{scene_id:p.config.scenes[0].id,request_key:id(),consent:true,settings:{width:512,height:288}});await studio.tick();state.complete=true;await studio.tick();const ready=await studio.detail(p.id,10);
  ready.config.scenes[0].selected_job=j.id;ready.config.timeline=[{id:id(),job:j.id,start:0,in:0,duration:2,track:'video',transition:'cut'}];await studio.save(p.id,10,ready.config,ready.revision);
  const copy=await studio.duplicate(p.id,10);assert.notEqual(copy.id,p.id);assert.equal(copy.jobs[0].state,'done');assert.notEqual(copy.config.timeline[0].job,j.id);assert.notEqual(copy.assets[0].id,ready.assets[0].id);
  await studio.remove(copy.id,10);assert.equal((await studio.detail(p.id,10)).assets.length,1);const original=await studio.asset(ready.assets[0].id,p.id,10);await fs.access(studio.assetPath(original));
});
test('consent, archived projects, scene bounds and active deletion are enforced before processing',async t=>{
  const {studio}=await fixture(t),p=await studio.create(10,'Film');p.config.scenes=[{id:id(),name:'Lake',type:'scenery',start:0,end:2,prompt:'Lake'}];await studio.save(p.id,10,p.config,p.revision);
  await assert.rejects(studio.enqueue(p.id,10,{scene_id:p.config.scenes[0].id,request_key:id()}),e=>e.status===422);
  await studio.enqueue(p.id,10,{scene_id:p.config.scenes[0].id,request_key:id(),consent:true});await assert.rejects(studio.remove(p.id,10),e=>e.status===409);
});
test('studio API requires authentication and ownership for uploads, streaming, mutation and deletion',async t=>{
  const {studio}=await fixture(t),express=require('express'),{createMusicVideoRouter}=require('../routes/musicVideos'),app=express();app.use(express.json());
  app.use('/api/music-videos',createMusicVideoRouter({studio,auth:(req,res,next)=>{if(!req.headers['x-test-user'])return res.status(401).json({message:'Sign in'});req.user={id:Number(req.headers['x-test-user'])};next();}}));
  const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));const base=`http://127.0.0.1:${server.address().port}/api/music-videos`;
  const p=await studio.create(10,'Private'),headers={'x-test-user':'10','Content-Type':'application/json'};
  assert.equal((await fetch(base+'/'+p.id)).status,401);
  assert.equal((await fetch(base+'/'+p.id,{headers:{'x-test-user':'20'}})).status,404);
  assert.equal((await fetch(base+'/'+p.id,{method:'PUT',headers:{...headers,Origin:'https://unrelated.test'},body:JSON.stringify({config:p.config,revision:1})})).status,403);
  assert.equal((await fetch(base+'/'+p.id,{method:'DELETE',headers,body:'{}'})).status,422);
  function form(consent=true){const data=new FormData();data.append('consent',String(consent));const bytes=Buffer.alloc(44);bytes.write('RIFF');bytes.write('WAVE',8);data.append('asset',new Blob([bytes],{type:'audio/wav'}),'../private.wav');return data;}
  assert.equal((await fetch(base+'/'+p.id+'/assets',{method:'POST',headers:{'x-test-user':'20'},body:form()})).status,404);
  assert.equal((await fetch(base+'/'+p.id+'/assets',{method:'POST',headers:{'x-test-user':'10'},body:form(false)})).status,422);
  const upload=await fetch(base+'/'+p.id+'/assets',{method:'POST',headers:{'x-test-user':'10'},body:form()});assert.equal(upload.status,201);const a=await upload.json();assert.equal(a.extension,'wav');
  assert.equal((await fetch(base+'/'+p.id+'/assets/'+a.id,{headers:{'x-test-user':'20'}})).status,404);
  const stream=await fetch(base+'/'+p.id+'/assets/'+a.id,{headers:{'x-test-user':'10',Range:'bytes=0-11'}});assert.equal(stream.status,206);assert.equal((await stream.arrayBuffer()).byteLength,12);assert.ok(stream.headers.get('cache-control').includes('private'));
});
test('FFmpeg audio analysis and mixed-frame-rate export preserve duration, silent edges, Unicode subtitles and timeline gaps',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'music-video-media-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const audio=path.join(root,'song.wav'),a=path.join(root,'red.mp4'),b=path.join(root,'blue.mp4'),output=path.join(root,'export.mp4'),ffmpeg=process.env.FFMPEG_BIN||'ffmpeg';
  await run(ffmpeg,['-v','error','-nostdin','-y','-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-t','3',audio]);
  for(const [file,color,fps]of [[a,'red',16],[b,'blue',25]])await run(ffmpeg,['-v','error','-nostdin','-y','-f','lavfi','-i',`color=c=${color}:s=256x256:r=${fps}:d=1.5`,'-c:v','libx264','-pix_fmt','yuv420p',file]);
  const media=createMusicVideoMedia(),analysis=await media.audio(audio);assert.equal(analysis.duration,3);assert.equal(analysis.bpm,null);assert.ok(analysis.waveform.every(v=>v===0));assert.equal(analysis.silence[0].start,0);
  const project=emptyProject('Timing test');project.settings={height:720,ratio:'16:9',fps:24,subtitles:true};project.lyrics=[{start:.25,end:1.5,text:'Ký ức · áo dài'}];
  const result=await media.compose({project,clips:[{file:a,start:0,in:0,duration:1,transition:'cut'},{file:b,start:1.5,in:0,duration:1.5,transition:'dissolve'}],audio,output,work:root});assert.ok(Math.abs(result.duration-3)<.05);
  const subtitle=await run(ffmpeg,['-v','error','-i',output,'-map','0:s:0','-f','srt','pipe:1']);assert.ok(subtitle.toString('utf8').includes('Ký ức · áo dài'));
  const black=await run(ffmpeg,['-v','error','-ss','1.25','-i',output,'-frames:v','1','-vf','scale=1:1','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);assert.ok([...black].every(v=>v<10));
});

module.exports={memoryDatabase};
