const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {createRemixSeparationController}=require('../controllers/remixSeparationController');
const {createVoiceReferences}=require('../services/voiceReferences');
const execute=require('util').promisify(require('child_process').execFile);

test('saving a separated voice checks project/job ownership, source freshness and voice consent',async()=>{
  const projectId='11111111-1111-4111-a111-111111111111',jobId='22222222-2222-4222-a222-222222222222',source='33333333-3333-4333-a333-333333333333.audio';
  const project={id:projectId,config_json:{lyrics:'Reviewed words',tracks:{source:{file:source}}}},row={id:jobId,project_id:projectId,state:'done',source_file:source,result_json:{vocals:{file:jobId+'-vocals.mp3'}}};
  let calls=[];
  const db={query:async(sql,args)=>[[...(args[1]===1&&args[0]===(sql.includes('audio_remix_projects')?projectId:jobId)?[sql.includes('audio_remix_projects')?project:row]:[])]]};
  const c=createRemixSeparationController({db,client:{},directory:path.join(os.tmpdir(),'owned-stems'),voices:{importClip:async(...args)=>{calls.push(args);return {id:'saved-reference',name:args[2],seconds:args[4]};}}});
  const invoke=async(body,user=1)=>{const res={code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;}};await c.saveReference({params:{id:projectId,job:jobId},user:{id:user},body},res);return res;};
  const input={name:'My separated voice',start:5,seconds:15,consent:true};
  assert.equal((await invoke(input,2)).code,404);assert.equal((await invoke({...input,consent:false})).code,422);assert.equal(calls.length,0);
  row.state='queued';assert.equal((await invoke(input)).code,404);row.state='done';
  project.config_json.tracks.source.file='changed.audio';assert.equal((await invoke(input)).code,409);project.config_json.tracks.source.file=source;
  row.result_json.vocals.file='../outside.mp3';assert.equal((await invoke(input)).code,404);row.result_json.vocals.file=jobId+'-vocals.mp3';
  const result=await invoke({...input,path:'untrusted-path-is-ignored'});assert.equal(result.code,201);assert.equal(calls.length,1);
  assert.equal(calls[0][0],1);assert.ok(calls[0][1].endsWith(path.join(projectId,jobId+'-vocals.mp3')));assert.deepEqual(calls[0].slice(2),[input.name,5,15]);assert.equal(project.config_json.lyrics,'Reviewed words');
});

test('voice excerpt import decodes a bounded clip into an independent library copy and cleans temporary files',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'voice-clip-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source=path.join(root,'separated-vocals.mp3'),directory=path.join(root,'voices'),original=Buffer.from('ID3original separated vocal fixture');await fs.writeFile(source,original);
  let clipSeconds=0,inserted,quota=0;
  const db={query:async(sql,args)=>{if(sql.startsWith('SELECT COUNT'))return [[{count:quota}]];if(sql.startsWith('INSERT')){inserted=args;return [{}];}throw Error(sql);}};
  const run=async(_bin,args)=>{
    assert.ok(args.includes('-protocol_whitelist'));
    if(args.includes('-show_entries'))return {stdout:JSON.stringify({format:{duration:args.at(-1)===source?90:clipSeconds},streams:[{codec_type:'audio'}]})};
    if(args.at(-1).endsWith('.clip.wav')){clipSeconds=Number(args[args.indexOf('-t')+1]);assert.equal(args[args.indexOf('-ss')+1],'12');}
    await fs.writeFile(args.at(-1),'RIFF0000WAVEdecoded fixture');return {stdout:''};
  };
  const store=createVoiceReferences({db,directory,execute:run});
  for(const [start,seconds]of [[-1,10],[0,2],[0,61],[85,10],[NaN,10]])await assert.rejects(()=>store.importClip(1,source,'Sample',start,seconds),{status:422});
  const sample=await store.importClip(1,source,'My sample',12,15);assert.equal(sample.seconds,15);assert.equal(inserted[1],1);assert.equal(inserted[2],'My sample');assert.equal(inserted[3],15);
  assert.deepEqual(await fs.readFile(source),original);assert.deepEqual(await fs.readdir(directory),[sample.id+'.wav']);
  quota=20;await assert.rejects(()=>store.importClip(1,source,'Another sample',12,15),{status:422});assert.deepEqual(await fs.readdir(directory),[sample.id+'.wav']);
});

test('real decoder imports the chosen duration without modifying the original separated audio',async t=>{
  const ffmpeg=process.env.FFMPEG_BIN||'ffmpeg',ffprobe=process.env.FFPROBE_BIN||'ffprobe';
  try{await execute(ffmpeg,['-version'],{windowsHide:true});await execute(ffprobe,['-version'],{windowsHide:true});}catch(_){t.skip('FFmpeg/FFprobe unavailable');return;}
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'real-voice-clip-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const source=path.join(root,'vocals.wav');await execute(ffmpeg,['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','12','-y',source],{windowsHide:true});
  const before=await fs.readFile(source),directory=path.join(root,'voices');
  const db={query:async sql=>sql.startsWith('SELECT COUNT')?[[{count:0}]]:[{}]};
  const sample=await createVoiceReferences({db,directory}).importClip(1,source,'Silent decoder test',4,5);
  assert.ok(Math.abs(sample.seconds-5)<.01);assert.deepEqual(await fs.readFile(source),before);assert.equal((await fs.readdir(directory)).length,1);
});
