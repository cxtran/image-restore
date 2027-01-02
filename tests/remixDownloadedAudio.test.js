const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {createRemixController}=require('../controllers/remixController');
test('downloaded source import checks both owners and permission, copies audio, and preserves the original download',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'remix-download-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source=path.join(root,'song.wav'),bytes=Buffer.from('RIFF0000WAVEsynthetic fixture');await fs.writeFile(source,bytes);
  const project={id:crypto.randomUUID(),user_id:1,name:'Cover',config_json:{tracks:{}}},job=crypto.randomUUID();let reads=0,seconds=15,active=0;
  const db={async query(sql,args){if(sql.startsWith('SELECT *'))return [[project].filter(p=>p.id===args[0]&&p.user_id===args[1])];if(sql.startsWith('SELECT (SELECT COUNT'))return [[{count:active}]];if(sql.startsWith('UPDATE')&&sql.includes('JSON_SET')){project.config_json.tracks.source=JSON.parse(args[1]);return [{}];}throw Error(sql);}};
  const controller=createRemixController({db,directory:path.join(root,'projects'),downloadedAudio:{async file(id,user,index){reads++;assert.equal(user,1);if(id!==job||index!==0)throw Object.assign(Error('Audio not found.'),{status:404});return {path:source,item:{title:'Saved song'}};}},execute:async()=>({stdout:JSON.stringify({format:{duration:seconds},streams:[{codec_type:'audio'}]})})});
  async function call(body={job_id:job,index:0,consent:true},user=1){const res={code:200,status(c){this.code=c;return this;},json(v){this.body=v;return this;}};await controller.importDownloaded({params:{id:project.id},user:{id:user},body},res);return res;}
  assert.equal((await call({job_id:job,index:0})).code,422);assert.equal(reads,0);assert.equal((await call(undefined,2)).code,404);assert.equal(reads,0);
  assert.equal((await call({job_id:crypto.randomUUID(),index:0,consent:true})).code,404);
  const imported=await call();assert.equal(imported.code,201);const track={...imported.body.tracks.source};assert.equal(track.name,'Saved song.wav');assert.equal(track.seconds,15);assert.deepEqual(await fs.readFile(path.join(root,'projects',project.id,track.file)),bytes);assert.deepEqual(await fs.readFile(source),bytes);
  active=1;assert.equal((await call()).code,409);active=0;seconds=601;assert.equal((await call()).code,422);assert.equal(project.config_json.tracks.source.file,track.file);seconds=15;
  await fs.truncate(source,100*1024*1024+1);assert.equal((await call()).code,413);assert.equal(project.config_json.tracks.source.file,track.file);
});
