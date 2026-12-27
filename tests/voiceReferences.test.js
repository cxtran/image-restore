const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {createVoiceReferences}=require('../services/voiceReferences');
const {createVoiceReferenceController}=require('../controllers/voiceReferenceController');
const {buildAudioWorkflow}=require('../utils/audioWorkflow');
const {validate}=require('../controllers/audioController');
test('voice references enforce ownership, decoding bounds, active-job protection and scoped deletion',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'voice-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const rows=new Map();let seconds=10,busy=0,coverBusy=0;
  const db={query:async(sql,args)=>{
    if(sql.startsWith('SELECT COUNT'))return [[{count:sql.includes('audio_generations')?busy+(sql.includes('audio_remix_arrangements')?coverBusy:0):[...rows.values()].filter(row=>row.user_id===args[0]).length}]];
    if(sql.startsWith('SELECT *'))return [[...rows.values()].filter(row=>row.id===args[0]&&row.user_id===args[1])];
    if(sql.startsWith('SELECT id'))return [[...rows.values()].filter(row=>row.user_id===args[0])];
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],name:args[2],seconds:args[3]});return [{}];}
    if(sql.startsWith('DELETE')){rows.delete(args[0]);return [{}];}throw new Error(sql);
  }};
  // Decoder is mocked; these header bytes are not a playable generated recording.
  const header=Buffer.from('RIFF0000WAVEfixture');
  const store=createVoiceReferences({db,directory,execute:async(_binary,args)=>{
    assert.ok(args.includes('-protocol_whitelist'));
    if(args.includes('-show_entries'))return {stdout:JSON.stringify({format:{duration:seconds},streams:[{codec_type:'audio'}]})};
    await fs.writeFile(args.at(-1),header);return {stdout:''};
  }});
  await assert.rejects(()=>store.upload(1,Buffer.from('not audio'),'Bad'),{status:422});
  seconds=90;await assert.rejects(()=>store.upload(1,header,'Too long'),{status:422});assert.equal((await fs.readdir(directory)).length,0);seconds=10;
  const sample=await store.upload(1,header,'My voice');assert.equal((await store.list(1)).length,1);assert.equal((await store.list(2)).length,0);
  await assert.rejects(()=>store.owned(sample.id,2),{status:404});await assert.rejects(()=>store.owned('../../etc',1),{status:404});
  busy=1;await assert.rejects(()=>store.remove(sample.id,1),{status:409});assert.equal(rows.size,1);busy=0;coverBusy=1;await assert.rejects(()=>store.remove(sample.id,1),{status:409});assert.equal(rows.size,1);coverBusy=0;
  await store.remove(sample.id,1);assert.equal(rows.size,0);assert.equal((await fs.readdir(directory)).length,0);
});
test('sample uploads require permission; song references connect through ACE timbre conditioning',async()=>{
  let writes=0;const controller=createVoiceReferenceController({store:{upload:async()=>{writes++;return {id:'voice'};}}});
  const res=()=>({code:200,status(n){this.code=n;return this;},json(b){this.body=b;return this;}});
  let r=res();await controller.upload({user:{id:1},file:{buffer:Buffer.from('fixture')},body:{name:'Voice',consent:'false'}},r);assert.equal(r.code,422);assert.equal(writes,0);
  r=res();await controller.upload({user:{id:1},file:{buffer:Buffer.from('fixture')},body:{name:'Voice',consent:'true'}},r);assert.equal(r.code,201);assert.equal(writes,1);
  const id='11111111-1111-4111-a111-111111111111',settings=validate({kind:'song',prompt:'Acoustic folk',lyrics:'Original lyric text',seconds:20,request_key:id,voice_reference_id:id});
  const graph=buildAudioWorkflow({...settings,seed:1,referenceAudio:`studio-voice-${id}.wav`},id);
  assert.equal(graph['4'].inputs.generate_audio_codes,false);assert.deepEqual(graph['8'].inputs.positive,['13',0]);assert.equal(graph['13'].class_type,'ReferenceTimbreAudio');assert.equal(graph['12'].class_type,'VAEEncodeAudio');
  assert.throws(()=>validate({kind:'instrumental',prompt:'Acoustic folk',seconds:20,request_key:id,voice_reference_id:id}),{status:400});
});
