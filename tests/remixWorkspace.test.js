const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os');
const {createRemixController}=require('../controllers/remixController');
const response=()=>({code:200,status(n){this.code=n;return this;},json(body){this.body=body;return this;},set(){return this;},type(){return this;},sendFile(file){this.file=file;return this;}});
test('remix projects save without audio and enforce upload consent, ownership, source preservation and scoped deletion',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'remix-workspace-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));const rows=new Map();let seconds=20,active=0;
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT COUNT')||sql.startsWith('SELECT (SELECT COUNT'))return [[{count:sql.includes('audio_remix_transcriptions')?active:rows.size}]];
    if(sql.startsWith('SELECT *'))return [[...rows.values()].filter(row=>sql.includes('id = ? AND user_id')?row.id===args[0]&&row.user_id===args[1]:row.user_id===args[0])];
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],name:args[2],config_json:JSON.parse(args[3])});return [{}];}
    if(sql.startsWith('UPDATE')&&sql.includes('JSON_MERGE_PATCH')){const row=rows.get(args[2]);row.name=args[0];row.config_json={...row.config_json,...JSON.parse(args[1])};return [{}];}
    if(sql.startsWith('UPDATE')&&sql.includes('JSON_SET')){const row=rows.get(args[2]);row.config_json.tracks[args[0].split('.').pop()]=JSON.parse(args[1]);return [{}];}
    if(sql.startsWith('DELETE')){rows.delete(args[0]);return [{}];}throw new Error(sql);
  }};
  const controller=createRemixController({db,directory,execute:async(_bin,args)=>{assert.ok(args.includes('-protocol_whitelist'));return {stdout:JSON.stringify({format:{duration:seconds},streams:[{codec_type:'audio'}]})};}});
  const invoke=async(action,body={},params={},user=1,file)=>{const r=response();await controller[action]({body,params,user:{id:user},file},r);return r;};
  const project=(await invoke('create',{name:'Acoustic arrangement',brief:'Keep the singing unchanged.'})).body;
  assert.deepEqual(project.tracks,{});assert.equal(project.preserve_melody,true);
  assert.equal(project.arrangement.cleanup,'preserve');assert.equal(project.arrangement.backing_db,0);assert.equal(project.arrangement.mix_version,2);
  assert.equal(project.arrangement.model,'ace-step-1.5');
  const xlSaved=await invoke('update',{name:project.name,arrangement:{model:'ace-step-1.5-xl-sft',change:'balanced',vocal_db:0,backing_db:0}},{id:project.id});
  assert.equal(xlSaved.body.arrangement.model,'ace-step-1.5-xl-sft');
  assert.equal((await invoke('update',{name:project.name,arrangement:{model:'unknown',change:'balanced',vocal_db:0,backing_db:0}},{id:project.id})).code,422);
  assert.equal((await invoke('update',{name:project.name,arrangement:{change:'balanced',cleanup:'unknown',vocal_db:0,backing_db:-6}},{id:project.id})).code,422);
  const cleanupSaved=await invoke('update',{name:project.name,arrangement:{change:'subtle',cleanup:'remove-vocals',vocal_db:0,backing_db:-6}},{id:project.id});assert.equal(cleanupSaved.body.arrangement.cleanup,'remove-vocals');
  assert.equal((await invoke('update',{name:'Not mine'},{id:project.id},2)).code,404);
  const voiceOnlySaved=await invoke('update',{name:project.name,arrangement:{mode:'voice-only',voice_choice:'ai:clear-tenor',change:'balanced',vocal_db:0,backing_db:0}},{id:project.id});
  assert.equal(voiceOnlySaved.code,200);assert.equal(voiceOnlySaved.body.arrangement.mode,'voice-only');assert.equal(voiceOnlySaved.body.arrangement.voice_choice,'ai:clear-tenor');
  const presetSaved=await invoke('update',{name:project.name,arrangement:{mode:'cover',voice_choice:'ai:warm-alto',change:'subtle',vocal_db:0,backing_db:0}},{id:project.id});assert.equal(presetSaved.body.arrangement.voice_choice,'ai:warm-alto');
  assert.equal((await invoke('update',{name:project.name,arrangement:{mode:'cover',voice_choice:'ai:unknown',change:'subtle',vocal_db:0,backing_db:0}},{id:project.id})).code,422);
  const file={buffer:Buffer.from('RIFF0000WAVEfixture'),originalname:'My song.wav'},params={id:project.id,slot:'source'};
  assert.equal((await invoke('upload',{consent:'false'},params,1,file)).code,422);
  assert.equal((await invoke('upload',{consent:'true'},params,2,file)).code,404);
  seconds=900;assert.equal((await invoke('upload',{consent:'true'},params,1,file)).code,422);seconds=20;
  const uploaded=await invoke('upload',{consent:'true'},params,1,file);assert.equal(uploaded.code,201);assert.equal(uploaded.body.tracks.source.seconds,20);
  const originalTrack={...uploaded.body.tracks.source};
  const replacementFile={buffer:Buffer.from('RIFF1111WAVEreplacement'),originalname:'My song.wav'};seconds=16;
  const replaced=await invoke('upload',{consent:'true'},params,1,replacementFile);assert.equal(replaced.code,201);
  const replacementTrack={...replaced.body.tracks.source};assert.notEqual(replacementTrack.file,originalTrack.file);assert.notEqual(replacementTrack.url,originalTrack.url);assert.match(replacementTrack.url,/\?v=/);assert.equal(replacementTrack.seconds,16);
  assert.deepEqual(await fs.readFile(path.join(directory,project.id,replacementTrack.file)),replacementFile.buffer);await assert.rejects(()=>fs.access(path.join(directory,project.id,originalTrack.file)));
  const failedReplacement=await invoke('upload',{consent:'true'},params,1,{buffer:Buffer.from('invalid file'),originalname:'broken.wav'});assert.equal(failedReplacement.code,422);assert.equal(rows.get(project.id).config_json.tracks.source.file,replacementTrack.file);assert.deepEqual(await fs.readFile(path.join(directory,project.id,replacementTrack.file)),replacementFile.buffer);
  seconds=20;
  active=1;assert.equal((await invoke('upload',{consent:'true'},params,1,file)).code,409);assert.equal((await invoke('remove',{}, {id:project.id})).code,409);active=0;
  assert.equal((await invoke('file',{},params,2)).code,404);assert.ok((await invoke('file',{},params)).file.startsWith(directory));
  const updated=await invoke('update',{name:'Revised brief',brief:'Simpler backing',preserve_melody:false},{id:project.id});assert.equal(updated.body.preserve_melody,true);assert.ok(updated.body.tracks.source);assert.deepEqual(file.buffer,Buffer.from('RIFF0000WAVEfixture'));
  assert.equal((await invoke('remove',{}, {id:'../../other'})).code,404);assert.equal((await invoke('remove',{}, {id:project.id},2)).code,404);
  assert.equal((await invoke('remove',{}, {id:project.id})).code,200);assert.equal(rows.size,0);assert.equal((await fs.readdir(directory)).length,0);
});
