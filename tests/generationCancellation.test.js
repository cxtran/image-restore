const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os');
const {createComfyCancellation,GenerationCancelled}=require('../utils/generationCancellation');
const {createRemixKaraokeController}=require('../controllers/remixKaraokeController');
const projectId='11111111-1111-4111-a111-111111111111',jobId='22222222-2222-4222-a222-222222222222',promptId='33333333-3333-4333-a333-333333333333',source='44444444-4444-4444-a444-444444444444.audio',backing='55555555-5555-4555-a555-555555555555-instrumental.mp3';
test('Comfy cancellation targets one prompt and never clears or interrupts somebody else’s work',async()=>{
 const calls=[],other='66666666-6666-4666-a666-666666666666';let pending=[promptId];
 const api={post:async(url)=>{calls.push(url);assert.equal(url,'/api/jobs/'+promptId+'/cancel');pending=[];return {data:{cancelled:true}};},get:async()=>({data:{queue_running:[[0,other]],queue_pending:pending.map(id=>[1,id])}})};
 assert.equal(await createComfyCancellation(api).cancel(promptId),true);assert.deepEqual(calls,['/api/jobs/'+promptId+'/cancel']);await assert.rejects(createComfyCancellation(api).cancel('../other'));
});
test('owner cancellation stops an active karaoke worker, retires its unfinished prompt and preserves completed assets',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-cancel-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const directory=path.join(root,projectId);await fs.mkdir(directory);await fs.writeFile(path.join(directory,source),'original source');await fs.writeFile(path.join(directory,backing),'instrumental');
 const cache=path.join(directory,'production','fixture');await fs.mkdir(cache,{recursive:true});const taskFile=path.join(cache,'motion.task.json');await fs.writeFile(taskFile,JSON.stringify({id:promptId,submitted_at:Date.now()}));await fs.writeFile(path.join(cache,'completed.jpg'),'completed scene');
 const settings={production_stage:'sample',cues:[{start:0,end:2,text:'Fixture words'}],inputs:{source,backing}},row={id:jobId,user_id:1,project_id:projectId,state:'pending',source_file:source,config_json:settings},rows=new Map([[jobId,row]]),project={id:projectId,config_json:{tracks:{source:{file:source,seconds:3}}}},cancelled=[];
 const db={query:async(sql,args=[])=>{
  if(sql.includes('FROM audio_remix_projects'))return [[...(args[1]===1?[project]:[])]];
  if(sql.startsWith('SELECT'))return [[...rows.values()].filter(r=>r.id===args[0]&&r.user_id===args[1]).map(r=>({...r}))];
  if(sql.includes("SET state = 'running'")){const r=rows.get(args[1]);if(r.state!=='pending')return [{affectedRows:0}];r.state='running';r.run_token=args[0];r.lease_until=new Date(Date.now()+90000);return [{affectedRows:1}];}
  if(sql.includes("SET state = 'cancelling'")){const r=rows.get(args[0]);if(['pending','running'].includes(r.state))r.state='cancelling';return [{affectedRows:1}];}
  if(sql.includes("SET state = 'cancelled'")){const r=rows.get(args[0]);if(r.state==='cancelling')r.state='cancelled';return [{affectedRows:1}];}
  if(sql.includes("SET state = 'failed'")||sql.includes("SET state = 'done'")){const r=rows.get(args[1]);if(r.state==='running'){r.state=sql.includes("'done'")?'done':'failed';r.result_json=args[0];}return [{affectedRows:0}];}
  return [{affectedRows:1}];
 }};
 let began;const started=new Promise(resolve=>began=resolve);let renders=0,aborted=false;
 const renderer={render:async(s,inputs,output,progress,control)=>{renders++;await control.onPrompt({id:promptId,cacheFile:taskFile});began();await new Promise((resolve,reject)=>control.signal.addEventListener('abort',()=>{aborted=true;reject(new GenerationCancelled());},{once:true}));}};
 const controller=createRemixKaraokeController({db,renderer,directory:root,canceller:{cancel:async id=>{cancelled.push(id);return true;}}});
 const invoke=async(user=1,id=jobId)=>{const res={code:200,status(n){this.code=n;return this;},json(value){this.body=value;return this;}};await controller.cancel({params:{id:projectId,job:id},user:{id:user}},res);return res;};
 const work=controller.processJob({...row});await started;assert.equal((await invoke(2)).code,404);assert.equal(aborted,false);
 assert.equal((await invoke()).code,202);await work;for(let i=0;i<3&&row.state!=='cancelled';i++)await controller.settleCancellation(row);
 assert.equal(aborted,true);assert.equal(row.state,'cancelled');assert.ok(cancelled.every(id=>id===promptId));assert.equal((JSON.parse(await fs.readFile(taskFile))).cancelled,true);assert.equal(await fs.readFile(path.join(cache,'completed.jpg'),'utf8'),'completed scene');assert.equal(await fs.readFile(path.join(directory,source),'utf8'),'original source');assert.equal(row.result_json,undefined);
 assert.equal((await invoke()).code,200);
 // The database clock owns lease expiry; local wall time may differ by hours.
 const staleId='99999999-9999-4999-a999-999999999999',stale={...row,id:staleId,state:'cancelling',run_token:'orphaned-worker',lease_until:new Date(Date.now()+8*60*60*1000),lease_expired:1};rows.set(staleId,stale);
 await controller.settleCancellation(stale);assert.equal(stale.state,'cancelled');
 const liveId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',live={...stale,id:liveId,state:'cancelling',lease_until:new Date(Date.now()-8*60*60*1000),lease_expired:0};rows.set(liveId,live);
 await controller.settleCancellation(live);assert.equal(live.state,'cancelling');

 const pendingId='77777777-7777-4777-a777-777777777777',queued={...row,id:pendingId,state:'pending',run_token:null};rows.set(pendingId,queued);await invoke(1,pendingId);await controller.settleCancellation(queued);await controller.processJob({...queued});assert.equal(queued.state,'cancelled');assert.equal(renders,1);
 const doneId='88888888-8888-4888-a888-888888888888',done={...row,id:doneId,state:'done',result_json:{files:{off:'vocals-off.mp4'}}};rows.set(doneId,done);assert.equal((await invoke(1,doneId)).body.karaoke.state,'done');assert.deepEqual(done.result_json.files,{off:'vocals-off.mp4'});
});
test('local karaoke encoding is killed when cancellation arrives',async t=>{
 const {EventEmitter}=require('events'),{PassThrough}=require('stream'),{createKaraokeRenderer}=require('../services/karaokeRenderer'),{karaokeSettings}=require('../utils/karaoke');const dir=await fs.mkdtemp(path.join(os.tmpdir(),'encoder-cancel-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const controller=new AbortController();let killed;
 const renderer=createKaraokeRenderer({execute:async()=>({stdout:JSON.stringify({streams:[{codec_type:'audio'}],format:{duration:3}})}),spawn:()=>{const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();child.kill=signal=>{killed=signal;queueMicrotask(()=>child.emit('close',null));};setImmediate(()=>controller.abort());return child;}});
 await assert.rejects(renderer.render(karaokeSettings({video_style:'plain',word_timing:'line',height:720,fps:6,cues:[{start:0,end:2,text:'Fixture'}]},3),{source:'fixture',backing:'fixture'},dir,()=>{},{signal:controller.signal}),error=>error.code==='GENERATION_CANCELLED');assert.equal(killed,'SIGKILL');
});

test('general video assembly stops its real FFmpeg process on cancellation',async t=>{
 const {promisify}=require('util'),exec=promisify(require('child_process').execFile),{createVideoMedia}=require('../utils/videoMedia');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'video-assemble-cancel-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));const clip=path.join(directory,'source.mp4');
 await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=6:d=1','-c:v','libx264','-pix_fmt','yuv420p','-y',clip],{windowsHide:true});
 const controller=new AbortController(),media=createVideoMedia(),work=media.assemble([clip],{width:1920,height:1080,fps:30,target_frames:30,transition_frames:0,segments:[{frames:30}]},path.join(directory,'partial.mp4'),{signal:controller.signal});const timer=setTimeout(()=>controller.abort(),20);
 try{await assert.rejects(work,error=>error.code==='GENERATION_CANCELLED');}finally{clearTimeout(timer);}
});
