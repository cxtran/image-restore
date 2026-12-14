const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {createAdminCleanup}=require('../services/adminCleanup');
const {createAdminCleanupController}=require('../controllers/adminCleanupController');

async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'admin-cleanup-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
  const uploads=path.join(root,'uploads'),sessions=path.join(root,'sessions');
  await fs.mkdir(path.join(uploads,'icons'),{recursive:true});await fs.mkdir(sessions);
  const images=[],versions=[],shows=[],runtime={files:[],sessions:[],expiredSessions:[]};
  const db={query:async sql=>[sql.includes('FROM image_versions')?versions:sql.includes('FROM private_slideshows')?shows:images]};
  const restoration={cleanupState:async()=>runtime,removeExpiredSession:async id=>{
    if(!runtime.expiredSessions.includes(id))return false;
    for(const name of await fs.readdir(sessions))if(name.startsWith(id+'.'))await fs.unlink(path.join(sessions,name));
    runtime.expiredSessions=runtime.expiredSessions.filter(item=>item!==id);return true;
  }};
  let time=Date.now();
  async function file(name,kind='photos',old=true) {
    const target=path.join(kind==='sessions'?sessions:uploads,name);await fs.writeFile(target,'temporary image data');
    if(old){const age=new Date(time-2*86400000);await fs.utimes(target,age,age);}return target;
  }
  const service=createAdminCleanup({db,restoration,uploads,sessions,now:()=>time});
  return {root,uploads,sessions,file,images,versions,shows,runtime,service,advance:()=>{time+=11*60000;}};
}
test('scan is read-only and cleanup preserves originals, versions, recipes, slideshows and active jobs',async t=>{
  const f=await fixture(t);
  const original=crypto.randomUUID()+'.png',saved='restored-'+crypto.randomUUID()+'.png',recipe='restored-'+crypto.randomUUID()+'.png',active='restored-'+crypto.randomUUID()+'.png',show='restored-'+crypto.randomUUID()+'.png';
  for(const name of [original,saved,recipe,active,show])await f.file(name);
  f.images.push({original_path:'/uploads/'+original,current_path:'/uploads/'+saved,icon_path:'/uploads/icons/1-icon.jpg'});
  f.versions.push({file_path:'/uploads/'+saved,operations_json:JSON.stringify({source_photo:recipe})});
  f.shows.push({config_json:{slides:[{url:'/uploads/'+show}]}});f.runtime.files.push(active);
  await f.file('icons/1-icon.jpg');await f.file('manual-photo.png');
  const orphan='restored-'+crypto.randomUUID()+'.png',candidate=await f.file(orphan);
  const recent='restored-'+crypto.randomUUID()+'.png';await f.file(recent,'photos',false);
  const stale='incoming-'+crypto.randomUUID()+'.bin';await f.file(stale);
  const plan=await f.service.scan(42);assert.equal(plan.photos.count,1);assert.equal(plan.cache.count,1);
  await fs.access(candidate);assert.equal(plan.docker.available,false);
  await assert.rejects(f.service.clean(99,plan.token,['photos']),{status:409});
  const result=await f.service.clean(42,plan.token,['photos','cache']);assert.equal(result.deletedFiles,2);
  await assert.rejects(fs.access(candidate));
  for(const name of [original,saved,recipe,active,show,recent,'manual-photo.png','icons/1-icon.jpg'])await fs.access(path.join(f.uploads,name));
  await assert.rejects(f.service.clean(42,plan.token,['photos']),{status:409});
});
test('cleanup rechecks added references, changed files, expired scans and symlinks',async t=>{
  const f=await fixture(t),protectedName='restored-'+crypto.randomUUID()+'.png',changedName='restored-'+crypto.randomUUID()+'.png';
  const protectedFile=await f.file(protectedName),changedFile=await f.file(changedName);
  const plan=await f.service.scan(42);
  f.versions.push({file_path:'/uploads/'+protectedName,operations_json:{}});
  await fs.writeFile(changedFile,'new content');
  const result=await f.service.clean(42,plan.token,['photos']);assert.equal(result.deletedFiles,0);assert.equal(result.skipped,2);
  await fs.access(protectedFile);await fs.access(changedFile);
  const expiring=await f.service.scan(42);f.advance();await assert.rejects(f.service.clean(42,expiring.token,['photos']),{status:409});
  const external=path.join(f.root,'external.txt');await fs.writeFile(external,'keep');
  const link=path.join(f.uploads,'restored-'+crypto.randomUUID()+'.png');
  try {await fs.symlink(external,link);}catch(error){if(error.code!=='EPERM')throw error;return;}
  const next=await f.service.scan(42);assert.ok(!next.examples.some(item=>item.name===path.basename(link)));await fs.access(external);
});
test('cache cleanup removes only expired terminal session groups and orphan buffers',async t=>{
  const f=await fixture(t),expired=crypto.randomUUID(),active=crypto.randomUUID(),orphan=crypto.randomUUID();
  f.runtime.sessions.push(expired,active);f.runtime.expiredSessions.push(expired);
  await f.file(expired+'.json','sessions');await f.file(expired+'.reference','sessions');
  await f.file(active+'.json','sessions');await f.file(active+'.reference','sessions');
  await f.file(orphan+'.reference','sessions');await f.file('timings.json','sessions');
  const plan=await f.service.scan(42);assert.equal(plan.cache.count,3);
  const result=await f.service.clean(42,plan.token,['cache']);assert.equal(result.deletedFiles,3);
  await fs.access(path.join(f.sessions,active+'.json'));await fs.access(path.join(f.sessions,active+'.reference'));await fs.access(path.join(f.sessions,'timings.json'));
});
test('destructive endpoint requires confirmation and rejects another origin',async()=>{
  let calls=0;const controller=createAdminCleanupController({service:{clean:async()=>{calls++;return {};}}});
  async function invoke(body,origin){const req={user:{id:42},body,get:key=>key==='origin'?origin:'example.com'};const res={set(){return this;},status(code){this.code=code;return this;},json(value){this.value=value;return this;}};await controller.clean(req,res);return res;}
  assert.equal((await invoke({})).code,422);
  assert.equal((await invoke({confirm:true},'https://other.example')).code,403);
  await invoke({confirm:true,token:'scanned',categories:['photos']},'https://example.com');assert.equal(calls,1);
});
test('the real job registry removes expired finished sessions but refuses active sessions',async t=>{
  const f=await fixture(t),finished=crypto.randomUUID(),active=crypto.randomUUID();
  for(const [id,done] of [[finished,true],[active,false]]) {
    const job={id,userId:42,memorialId:7,created:Date.now()-2*86400000,mode:'preview',finished:done,
      settings:{backend:'comfyui'},sourcePhoto:'original.png',localFile:done?'old-preview.png':undefined,
      lastStatus:{state:done?'done':'running',progress:done?100:50}};
    await fs.writeFile(path.join(f.sessions,id+'.json'),JSON.stringify({version:1,job}));
  }
  const controller=require('../controllers/restorationController').createRestorationController({
    db:{query:async()=>[[]]},uploads:f.uploads,historyRoot:path.dirname(f.sessions),
    comfy:{},originals:{preserve:async()=>{},remove:async()=>{}}
  });
  // The controller's session directory is historyRoot/sessions.
  const state=await controller.cleanupState();assert.deepEqual(state.expiredSessions,[finished]);
  assert.equal(await controller.removeExpiredSession(active),false);
  assert.equal(await controller.removeExpiredSession(finished),true);
  assert.ok(!(await controller.cleanupState()).sessions.includes(finished));
  await fs.access(path.join(f.sessions,active+'.json'));
});
