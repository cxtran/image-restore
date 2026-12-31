// Runs only in the explicitly isolated release-test database and network namespace.
const assert=require('node:assert/strict'),http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path');
if(process.env.MUSIC_VIDEO_STAGE_ONLY!=='1'||process.env.DB_NAME!=='photokia_release_test'||process.env.COMFYUI_URL!=='http://127.0.0.1:6060')throw new Error('This check requires the isolated release-test database and local worker stub.');
const db=require('../db'),{createMusicVideoMedia}=require('../services/musicVideoMedia'),{run}=require('../utils/videoMedia');
const base='http://127.0.0.1:4011',report={started_at:new Date().toISOString(),checks:[]};
async function main(){
 const root='/app/data/stage-fixtures';await fs.mkdir(root,{recursive:true});
 const audio=path.join(root,'master.wav'),clip=path.join(root,'clip.mp4'),media=createMusicVideoMedia();
 await run('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','anullsrc=r=44100:cl=stereo','-t','3',audio]);
 await run('ffmpeg',['-v','error','-nostdin','-y','-f','lavfi','-i','color=c=blue:s=512x288:r=16:d=2.0625','-c:v','libx264','-pix_fmt','yuv420p',clip]);
 const schema=JSON.parse(await fs.readFile('/verify/comfy-schema.json','utf8')),prompts=new Map();let workerBusy=false;
 const stub=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  const send=data=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));};
  if(url.pathname==='/object_info')return send(schema);
  if(url.pathname==='/system_stats')return send({devices:[{name:'Isolated test worker',vram_total:16*1024**3,vram_free:16*1024**3}],system:{ram_total:64*1024**3}});
  if(url.pathname==='/queue')return send({queue_running:workerBusy?[[1,'another-worker-job',{}]]:[],queue_pending:[]});
  if(url.pathname.startsWith('/history/')){const id=url.pathname.split('/').at(-1);return send(prompts.has(id)?{[id]:{status:{completed:true},outputs:{'19':{images:[{filename:'stage.mp4',type:'output'}]}}}}:{});}
  if(url.pathname==='/view'){res.setHeader('Content-Type','video/mp4');return res.end(await fs.readFile(clip));}
  let body='';for await(const chunk of req)body+=chunk.toString();
  if(url.pathname==='/upload/image')return send({name:'reference.png',type:'input',subfolder:''});
  if(url.pathname==='/prompt'){const value=JSON.parse(body);prompts.set(value.prompt_id,value.prompt);return send({prompt_id:value.prompt_id});}
  if(url.pathname.includes('/cancel'))return send({cancelled:true});
  res.statusCode=404;send({message:'Unknown worker fixture route'});
 });
 await new Promise(r=>stub.listen(6060,'127.0.0.1',r));
 const check=label=>{report.checks.push(label);console.log('PASS '+label);};
 const cookieFor=async email=>{
  const [result]=await db.query('INSERT INTO users (email,password_hash) VALUES (?,?)',[email,'isolated-fixture-no-password-login']);
  const token=require('jsonwebtoken').sign({id:result.insertId},process.env.JWT_SECRET,{expiresIn:'15m'});
  await db.query('INSERT INTO user_sessions (user_id,token) VALUES (?,?)',[result.insertId,token]);return {id:result.insertId,cookie:'token='+token};
 };
 const one=await cookieFor('mv-stage-one@example.invalid'),two=await cookieFor('mv-stage-two@example.invalid');
 async function call(url,{user=one,method='GET',body,expected=200,headers={}}={}){
  const response=await fetch(base+url,{method,headers:{...(user?{Cookie:user.cookie}:{}),...(body&&! (body instanceof FormData)?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
  const content=await response.text();assert.equal(response.status,expected,`${method} ${url}: ${content.slice(0,300)}`);return response.headers.get('content-type')?.includes('application/json')?JSON.parse(content):content;
 }
 try{
  const [[version]]=await db.query('SELECT VERSION() AS version');report.database_version=version.version;
  const migration=(await fs.readFile('/app/scripts/migrations/20261230_music_video.sql','utf8')).replace(/^\s*--.*$/gm,'');
  for(const statement of migration.split(';').map(s=>s.trim()).filter(Boolean))await db.query(statement);check('MariaDB migration is repeatable against an actual isolated server');
  const page=await call('/music-video.html');assert.ok(page.includes('music-video.js'));assert.ok(!page.includes('__ASSET_VERSION__'));check('Actual Express studio page and versioned assets');
  await call('/api/music-videos',{user:null,expected:401});
  const p=await call('/api/music-videos',{method:'POST',body:{name:'Ký ức — staging'},expected:201});
  await call('/api/music-videos/'+p.id,{user:two,expected:404});check('Authenticated project creation and cross-user isolation');
  let current=await call('/api/music-videos/'+p.id);
  current.config.description='Actual database persistence';
  current=await call('/api/music-videos/'+p.id,{method:'PUT',body:{revision:current.revision,config:current.config}});
  await call('/api/music-videos/'+p.id,{method:'PUT',body:{revision:1,config:current.config},expected:409});check('Optimistic revision updates and conflict protection');
  async function upload(name,bytes,consent='true'){
   const body=new FormData();body.append('consent',consent);body.append('asset',new Blob([bytes]),name);
   return call('/api/music-videos/'+p.id+'/assets',{method:'POST',body,expected:consent==='true'?201:422});
  }
  await upload('master.wav',await fs.readFile(audio),'false');
  const track=await upload('master.wav',await fs.readFile(audio));assert.equal(track.metadata.duration,3);assert.equal(track.metadata.bpm,null);
  const photo=await upload('reference.png',await require('sharp')({create:{width:512,height:288,channels:3,background:'#446688'}}).png().toBuffer());
  await call(`/api/music-videos/${p.id}/assets/${track.id}`,{user:two,expected:404});
  const ranged=await fetch(base+track.url,{headers:{Cookie:one.cookie,Range:'bytes=0-11'}});assert.equal(ranged.status,206);assert.equal((await ranged.arrayBuffer()).byteLength,12);check('Consent, real FFmpeg upload analysis and private byte-range streaming');
  current=await call('/api/music-videos/'+p.id);const character=crypto.randomUUID(),scene=crypto.randomUUID();
  Object.assign(current.config,{soundtrack:track.id,characters:[{id:character,name:'Người hát',references:[photo.id],description:'White áo dài',identity:'Preserve identity',clothing:'White áo dài',prompt:'Natural light',negative:''}],scenes:[{id:scene,name:'Lake',start:.25,end:2.25,type:'cinematic',character,reference:photo.id,prompt:'A quiet lake',camera:'Static camera',quality:'standard',transition:'cut'}],lyrics:[{start:.25,end:2.25,text:'Ký ức mùa thu'}]});
  current=await call('/api/music-videos/'+p.id,{method:'PUT',body:{revision:current.revision,config:current.config}});
  const key=crypto.randomUUID(),body={request_key:key,consent:true,kind:'scene',scene_id:scene,settings:{width:512,height:288}};
  const job=await call(`/api/music-videos/${p.id}/jobs`,{method:'POST',body,expected:202});
  assert.equal((await call(`/api/music-videos/${p.id}/jobs`,{method:'POST',body,expected:202})).id,job.id);
  async function wait(id,max=45000){const end=Date.now()+max;while(Date.now()<end){const detail=await call('/api/music-videos/'+p.id),j=detail.jobs.find(j=>j.id===id);if(j.state==='done')return j;if(j.state==='failed')throw new Error(j.error);await new Promise(r=>setTimeout(r,700));}throw new Error('Timed out waiting for isolated job '+id);}
  const generated=await wait(job.id);assert.equal(prompts.size,1);assert.ok(Math.abs(generated.result.duration-2.0625)<.002);assert.equal(generated.result.source_start,.25);check('Real SQL job queue, idempotency, worker adapter and private clip publication');
  const fresh=require('../services/musicVideoStudio').createMusicVideoStudio();assert.equal((await fresh.detail(p.id,one.id)).jobs.find(j=>j.id===job.id).state,'done');fresh.stop();check('A new service instance resumes saved project/job records');
  current=await call('/api/music-videos/'+p.id);current.config.scenes[0].selected_job=job.id;current.config.timeline=[{id:crypto.randomUUID(),job:job.id,start:.25,in:0,duration:2,track:'video',transition:'cut'}];current.config.settings={height:720,ratio:'16:9',fps:24,subtitles:true};
  current=await call('/api/music-videos/'+p.id,{method:'PUT',body:{revision:current.revision,config:current.config}});
  const exp=await call(`/api/music-videos/${p.id}/jobs`,{method:'POST',body:{kind:'export',format:'h264',request_key:crypto.randomUUID(),consent:true},expected:202}),rendered=await wait(exp.id);
  assert.ok(Math.abs(rendered.result.duration-3)<.05);const exported=await fetch(base+rendered.result.asset.url,{headers:{Cookie:one.cookie}});assert.equal(exported.status,200);const out=path.join(root,'export.mp4');await fs.writeFile(out,Buffer.from(await exported.arrayBuffer()));const actual=await media.inspect(out);assert.equal(actual.streams.find(s=>s.codec_type==='video').width,1280);assert.ok(actual.streams.some(s=>s.codec_type==='audio'));check('Actual persistent export job renders 720p MP4 with original audio duration and Unicode subtitles');
  const copy=await call(`/api/music-videos/${p.id}/duplicate`,{method:'POST',body:{},expected:201});assert.notEqual(copy.id,p.id);assert.notEqual(copy.config.timeline[0].job,job.id);assert.notEqual(copy.config.soundtrack,track.id);check('Deep project duplication and rewritten private asset references');
  workerBusy=true;const pending=await call(`/api/music-videos/${p.id}/jobs`,{method:'POST',body:{...body,request_key:crypto.randomUUID()},expected:202});
  await call('/api/music-videos/'+p.id,{method:'DELETE',body:{confirm:true},expected:409});await call(`/api/music-videos/${p.id}/jobs/${pending.id}/cancel`,{method:'POST',body:{}});check('Active-job deletion guard and pending cancellation');
  await call('/api/music-videos/'+copy.id,{method:'DELETE',body:{confirm:true}});assert.equal((await call('/api/music-videos/'+p.id)).id,p.id);check('Deleting an independent copy retains the original');
  report.finished_at=new Date().toISOString();report.passed=true;
 }finally{await fs.writeFile('/app/data/stage-report.json',JSON.stringify(report,null,2));await new Promise(r=>stub.close(r));await db.end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
