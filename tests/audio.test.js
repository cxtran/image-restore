const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises'), path = require('path'), os = require('os'), crypto = require('crypto');
const express = require('express');
const { createAudioController, validate } = require('../controllers/audioController');
const { createAudioLyricsController } = require('../controllers/audioLyricsController');
const { installedAudioModels, buildAudioWorkflow } = require('../utils/audioWorkflow');
const key = () => crypto.randomUUID();
const body = () => ({ title: 'Morning light', kind: 'song', prompt: 'A gentle acoustic folk song about home.', lyrics: '[Verse]\nAn original lyric supplied by the user', seconds: 30, bpm: 90, language: 'en', key: 'C major', request_key: key() });
function inventory() {
  const nodes = Object.fromEntries(['UNETLoader','DualCLIPLoader','VAELoader','CheckpointLoaderSimple','CLIPLoader','CLIPTextEncode','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','KSampler','VAEDecodeAudio','SaveAudioMP3','ConditioningStableAudio','EmptyLatentAudio'].map(name=>[name,{input:{required:{}}}]));
  nodes.UNETLoader.input.required.unet_name = [['acestep_v1.5_turbo.safetensors']];
  nodes.DualCLIPLoader.input.required.clip_name1 = [['qwen_0.6b_ace15.safetensors','qwen_1.7b_ace15.safetensors']];
  nodes.VAELoader.input.required.vae_name = [['ace_1.5_vae.safetensors']];
  nodes.CheckpointLoaderSimple.input.required.ckpt_name = [['stable-audio-open-1.0.safetensors']];
  nodes.CLIPLoader.input.required.clip_name = [['t5-base.safetensors']];
  return nodes;
}
test('audio requests select only installed supported models, isolate vocals, and bound GPU work', () => {
  const nodes = inventory(); assert.equal(installedAudioModels(nodes).length,2);
  // The exact node name, not similarly named API nodes, is required.
  nodes.TextEncodeAceStepAudio1_5 = {}; delete nodes['TextEncodeAceStepAudio1.5'];
  assert.deepEqual(installedAudioModels(nodes).map(model=>model.id),['stable-audio-open']);
  for(const settings of [{...body(),seconds:601},{...body(),kind:'effect',seconds:48},{...body(),kind:'other'},{...body(),lyrics:''},{...body(),bpm:500},{...body(),language:'bad'},{...body(),request_key:'bad'}]) assert.throws(()=>validate(settings),{status:400});
  for (const kind of ['song','instrumental']) {
    for (const seconds of [181,240,600]) {
      const settings=validate({...body(),kind,seconds});
      const workflow=buildAudioWorkflow({...settings,seed:17},key());
      assert.equal(workflow['4'].inputs.duration,seconds);
      assert.equal(workflow['6'].inputs.seconds,seconds);
    }
  }
  const song=validate(body()),graph=buildAudioWorkflow({...song,seed:17},key());
  assert.equal(graph['4'].inputs.lyrics,song.lyrics);assert.equal(graph['4'].inputs.generate_audio_codes,true);assert.equal(graph['8'].inputs.cfg,1);assert.equal(graph['8'].inputs.steps,8);
  const instrumental=validate({...body(),kind:'instrumental'}),instrumentGraph=buildAudioWorkflow({...instrumental,seed:3},key());assert.equal(instrumental.lyrics,'');assert.equal(instrumentGraph['4'].inputs.lyrics,'[Instrumental]');
  const effect=validate({...body(),kind:'effect',seconds:3}),sound=buildAudioWorkflow({...effect,seed:4},key());assert.equal(effect.model,'stable-audio-open');assert.equal(sound['7'].inputs.seconds_total,3);assert.deepEqual(sound['9'].inputs.vae,['1',2]);assert.throws(()=>buildAudioWorkflow(song,'../../bad'));
  assert.equal(validate({...body(),kind:'effect',seconds:3,bpm:'',key:'',language:''}).bpm,120);
});
function fakeDb() {
  const rows = new Map(); let tail = Promise.resolve();
  async function query(sql, args=[]) {
    if(sql.startsWith('SELECT id FROM users')) return [[{id:args[0]}]];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(row=>row.user_id===args[0]&&(sql.includes('INTERVAL')||['pending','queued'].includes(row.state))).length}]];
    if(sql.startsWith('SELECT')) {
      let result=[...rows.values()];
      if(sql.includes('share_token = ?'))result=result.filter(row=>row.share_token===args[0]&&row.state==='saved');
      else if(sql.includes('request_key = ?'))result=result.filter(row=>row.user_id===args[0]&&row.request_key===args[1]);
      else if(sql.includes('id = ? AND user_id = ?'))result=result.filter(row=>row.id===args[0]&&row.user_id===args[1]&&row.state!=='deleted');
      else if(sql.includes('user_id = ?'))result=result.filter(row=>row.user_id===args[0]&&row.state!=='deleted');
      return [result.map(row=>({...row}))];
    }
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],request_key:args[2],state:'pending',config_json:args[3],created_at:new Date(),share_token:null});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){
      const id=sql.includes("state = 'failed'")||sql.includes('share_token = ?')?args[1]:args[0];const row=rows.get(id);if(!row)return [{affectedRows:0}];
      if(sql.startsWith("UPDATE audio_generations SET state = 'queued'")){if(row.state!=='pending')return [{affectedRows:0}];row.state='queued';row.submitted_at=new Date();}
      else if(sql.startsWith("UPDATE audio_generations SET state = 'failed'")){row.state='failed';row.error=args[0];}
      else if(sql.startsWith("UPDATE audio_generations SET state = 'saved'")){row.state='saved';row.error=null;}
      else if(sql.startsWith("UPDATE audio_generations SET state = 'deleted'")){row.state='deleted';row.share_token=null;}
      else if(sql.includes('share_token = ?')&&row.share_token===null)row.share_token=args[0];
      return [{affectedRows:1}];
    }
    throw new Error('Unexpected query '+sql);
  }
  return {rows,query,async getConnection(){let release;return {query,async beginTransaction(){const previous=tail;tail=new Promise(resolve=>release=resolve);await previous;},async commit(){release?.();release=null;},async rollback(){release?.();release=null;},release(){release?.();}};}};
}
async function fixture(t, options={}) {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'studio-audio-')),db=fakeDb(),nodes=inventory(),history={},submitted=[];
  let offline=false,invalidFile=false;
  const bytes=Buffer.concat([Buffer.from('ID3'),Buffer.alloc(256)]);
  const client={async get(url){
    if(url.startsWith('/object_info/')){const name=url.split('/').pop();return {data:{[name]:nodes[name]}};}
    if(url.startsWith('/history/')){const id=url.split('/').pop();return {data:history[id]?{[id]:history[id]}:{}};}
    if(url==='/queue'){if(options.queueOffline)throw new Error('Queue unavailable');return {data:{queue_running:options.running?submitted.map(job=>[0,job.prompt_id]):[],queue_pending:options.running?[]:submitted.map(job=>[0,job.prompt_id])}};}
    if(url==='/view'){if(offline)throw new Error('Temporary network failure');return {data:invalidFile?Buffer.from('<html>not mp3</html>'):bytes};}
    throw new Error('Unexpected '+url);
  },async post(_url,job){submitted.push(job);if(options.lostResponse)throw new Error('Response lost after submission');return {data:{prompt_id:job.prompt_id}};}};
  const c=createAudioController({db,client,directory}),app=express();app.use(express.json());
  app.get('/listen/:token',c.publicFile);app.use((req,_res,next)=>{req.user={id:Number(req.headers['x-user']||1)};next();});
  app.get('/models',c.models);app.get('/',c.list);app.post('/',c.start);app.get('/:id/file',c.file);app.get('/:id/download',c.download);app.post('/:id/share',c.share);app.delete('/:id',c.remove);
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(directory,{recursive:true,force:true});});
  const request=async(url,method='GET',value,user=1,headers={})=>{const res=await fetch(`http://127.0.0.1:${server.address().port}${url}`,{method,headers:{'Content-Type':'application/json','x-user':String(user),...headers},...(value?{body:JSON.stringify(value)}:{})});const text=await res.text();let data;try{data=JSON.parse(text);}catch{data=text;}return {status:res.status,data,headers:res.headers};};
  const finish=id=>{history[id]={status:{completed:true,status_str:'success'},outputs:{'10':{audio:[{filename:`studio-${id}_00001.mp3`,subfolder:'audio',type:'output'}]}}};};
  return {request,db,history,submitted,directory,finish,setOffline:value=>offline=value,setInvalid:value=>invalidFile=value};
}
test('audio submission is owner scoped, deduplicated across retries and concurrent requests, and limits active work',async t=>{
  const f=await fixture(t),input=body();
  const results=await Promise.all([f.request('/','POST',input),f.request('/','POST',input)]);assert.ok(results.every(result=>[200,202].includes(result.status)));assert.equal(f.submitted.length,1);const id=results[0].data.id;
  assert.equal((await f.request('/','POST',{...input,prompt:'Different prompt'})).status,409);
  assert.equal((await f.request('/','POST',body())).status,429);
  assert.equal((await f.request(`/${id}/file`,'GET',null,2)).status,404);
  assert.equal((await f.request(`/${id}/share`,'POST',{},2)).status,404);
  assert.equal((await f.request('/','GET',null,2)).data.length,0);
  assert.equal((await f.request(`/${id}`,'DELETE')).status,409);
  assert.equal((await f.request('/','POST',{...body(),kind:'effect',seconds:999})).status,400);
});

test('separate style and content persist across API reads and retries with automatic musical settings',async t=>{
  const f=await fixture(t),input={...body(),content:'A sad story of returning home',style_prompt:'Vietnamese bolero with nylon guitar',style_id:'bolero',tempo_mode:'auto',key_mode:'auto',instrument_mode:'custom',instruments:['piano','nylon-guitar']};
  const created=await f.request('/','POST',input);assert.equal(created.status,202);
  assert.equal(created.data.content,input.content);assert.equal(created.data.style_prompt,input.style_prompt);
  assert.deepEqual(created.data.instruments,['nylon-guitar','piano']);assert.match(f.submitted[0].prompt['4'].inputs.tags,/Main instrument selection:/);
  assert.equal(created.data.bpm,70);assert.equal(created.data.key,'A minor');
  assert.equal(f.submitted[0].prompt['4'].inputs.bpm,70);assert.equal(f.submitted[0].prompt['4'].inputs.keyscale,'A minor');
  const read=(await f.request('/')).data[0];assert.equal(read.content,input.content);assert.equal(read.style_id,'bolero');
  assert.equal(read.phase,'queued');assert.ok(Number.isFinite(Date.parse(read.checked_at)));assert.ok(Number.isFinite(Date.parse(read.submitted_at)));
  assert.equal((await f.request('/','POST',input)).status,200);assert.equal(f.submitted.length,1);
  assert.equal((await f.request('/','POST',{...input,content:'A different story'})).status,409);
});

test('running status is confirmed by the AI queue and is not fabricated during an outage',async t=>{
  const options={running:true},f=await fixture(t,options);await f.request('/','POST',body());
  const row=(await f.request('/')).data[0];assert.equal(row.phase,'running');assert.match(row.status,/Creating audio/);assert.ok(row.checked_at);
  options.queueOffline=true;const uncertain=(await f.request('/')).data[0];assert.equal(uncertain.checked_at,null);assert.equal(uncertain.phase,'unconfirmed');
  options.queueOffline=false;
  f.finish(row.id);const saved=(await f.request('/')).data[0];assert.equal(saved.state,'saved');assert.equal(saved.checked_at,null);
});
test('lost submission response recovers by ID without generating twice, preserves files on download outages, and shares only after consent',async t=>{
  const f=await fixture(t,{lostResponse:true}),input=body(),start=await f.request('/','POST',input),id=start.data.id;
  assert.equal(start.status,202);assert.equal(f.submitted.length,1);await f.request('/','POST',input);await f.request('/');assert.equal(f.submitted.length,1);
  f.finish(id);f.setOffline(true);assert.equal((await f.request('/')).data[0].state,'queued');f.setOffline(false);
  const saved=(await f.request('/')).data[0];assert.equal(saved.state,'saved');assert.equal(saved.share_token,undefined);
  assert.equal((await f.request('/listen/'+ 'a'.repeat(64))).status,404);
  const stream=await f.request(`/${id}/file`);assert.equal(stream.status,200);assert.match(stream.headers.get('content-type'),/audio\/mpeg/);
  const range=await f.request(`/${id}/file`,'GET',null,1,{Range:'bytes=0-2'});assert.equal(range.status,206);assert.equal(range.data,'ID3');
  const share=await f.request(`/${id}/share`,'POST',{});assert.match(share.data.url,/\/listen\/[a-f0-9]{64}$/);assert.equal((await f.request(share.data.url.replace('/api/audio',''),'GET',null,2)).status,200);
  assert.equal((await f.request(`/${id}/share`,'POST',{})).data.url,share.data.url);
  assert.match((await f.request(`/${id}/download`)).headers.get('content-disposition'),/attachment/);
  assert.equal((await f.request(`/${id}`,'DELETE',null,2)).status,404);assert.equal((await f.request(`/${id}`,'DELETE')).status,200);
  assert.equal((await f.request(share.data.url.replace('/api/audio',''))).status,404);assert.equal((await fs.readdir(f.directory)).length,0);
});
test('failed audio and malformed outputs become actionable failures instead of stuck work',async t=>{
  const f=await fixture(t);let created=await f.request('/','POST',body());let id=created.data.id;
  f.history[id]={status:{status_str:'error',messages:[['execution_error',{exception_type:'OutOfMemoryError'}]]}};
  let rows=(await f.request('/')).data;assert.equal(rows[0].state,'failed');assert.match(rows[0].error,/memory/);
  created=await f.request('/','POST',{...body(),kind:'ambience',seconds:4});id=created.data.id;f.finish(id);f.setInvalid(true);
  rows=(await f.request('/')).data;assert.equal(rows.find(row=>row.id===id).state,'failed');assert.equal((await fs.readdir(f.directory)).length,0);
});
test('lyrics assistance uses the remote text model, bounds input, and retains user text on failure',async()=>{
  let sent;const handler=createAudioLyricsController({client:{post:async(_url,body)=>{sent=body;return {data:{message:{content:'[Verse]\nOriginal text'}}};}},model:'remote-text'});
  const res=()=>({statusCode:200,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}});
  let output=res();await handler({user:{id:1},body:{prompt:'A hopeful journey',language:'vi',seconds:30}},output);assert.equal(output.body.lyrics,'[Verse]\nOriginal text');assert.match(sent.messages[0].content,/language code vi/);assert.match(sent.messages[0].content,/original/i);assert.equal(sent.model,'remote-text');
  output=res();await handler({user:{id:1},body:{prompt:'A hopeful journey',language:'fr',seconds:600}},output);assert.equal(output.statusCode,200);assert.match(sent.messages[0].content,/language code fr/);assert.match(sent.messages[0].content,/600 seconds/);
  output=res();await handler({user:{id:1},body:{prompt:'A hopeful journey',seconds:601}},output);assert.equal(output.statusCode,400);
  output=res();await handler({user:{id:1},body:{prompt:'',seconds:30}},output);assert.equal(output.statusCode,400);
  const failed=createAudioLyricsController({client:{post:async()=>{throw new Error('secret host credentials');}}});output=res();await failed({user:{id:1},body:{prompt:'A hopeful journey',seconds:30}},output);assert.equal(output.statusCode,503);assert.ok(!JSON.stringify(output.body).includes('secret'));
});
