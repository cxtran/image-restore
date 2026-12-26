const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
const {createRemixArrangementController}=require('../controllers/remixArrangementController');
const id='11111111-1111-4111-a111-111111111111';
test('arrangement uses ACE-Step on bounded source windows and mixes the original vocal timeline',()=>{
  const s={seconds:390,change:'balanced',brief:'Gentle acoustic instruments',seed:51,vocal_db:0,backing_db:-6,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  const graph=buildArrangementWorkflow(s,id),nodes=Object.values(graph),trims=nodes.filter(n=>n.class_type==='TrimAudioDuration');
  assert.equal(trims.length,7);assert.ok(trims.every(n=>n.inputs.duration<=60));assert.ok(Math.abs(trims.reduce((sum,n)=>sum+n.inputs.duration,0)-2*(trims.length-1)-390)<1e-8);
  assert.equal(nodes.filter(n=>n.class_type==='PhotoStudioCrossfadeAudio').length,6);
  const mix=nodes.find(n=>n.class_type==='PhotoStudioArrangementMix');assert.deepEqual(mix.inputs.vocals,['6',0]);assert.equal(graph['6'].inputs.audio,s.vocalsAudio);assert.equal(mix.inputs.seconds,390);
  for(const n of nodes.filter(n=>n.class_type==='KSampler'))assert.equal(graph[n.inputs.latent_image[0]].class_type,'VAEEncodeAudio');
  const clean=nodes.find(n=>n.class_type==='PhotoStudioSeparateVocals');assert.ok(clean);assert.equal(mix.inputs.backing[1],1);assert.ok(!nodes.some(n=>n.class_type==='EmptyAceStep1.5LatentAudio'));
  assert.throws(()=>buildArrangementWorkflow({...s,seconds:601},id));assert.throws(()=>buildArrangementWorkflow({...s,vocalsAudio:'../elsewhere.mp3'},id));
});
test('revised arrangement preserves instrument detail by default and keeps source guidance at every strength',()=>{
  const s={workflow_version:2,cleanup:'preserve',seconds:130,change:'balanced',brief:'Gentle acoustic instruments',seed:51,vocal_db:0,backing_db:-6,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  for(const [change,denoise]of Object.entries({subtle:.25,balanced:.45,bold:.7})){
    const graph=buildArrangementWorkflow({...s,change},id),nodes=Object.values(graph);
    assert.ok(!nodes.some(n=>n.class_type==='PhotoStudioSeparateVocals'));
    for(const sampler of nodes.filter(n=>n.class_type==='KSampler')){assert.equal(sampler.inputs.denoise,denoise);assert.equal(graph[sampler.inputs.latent_image[0]].class_type,'VAEEncodeAudio');}
    const mix=nodes.find(n=>n.class_type==='PhotoStudioArrangementMix');assert.deepEqual(mix.inputs.vocals,['6',0]);assert.deepEqual(mix.inputs.backing,graph['11'].inputs.audio);assert.equal(graph[mix.inputs.backing[0]].class_type,'PhotoStudioCrossfadeAudio');
  }
  const cleaned=buildArrangementWorkflow({...s,cleanup:'remove-vocals'},id),separated=Object.entries(cleaned).find(([,n])=>n.class_type==='PhotoStudioSeparateVocals');
  assert.ok(separated);assert.deepEqual(cleaned['11'].inputs.audio,[separated[0],1]);
  assert.throws(()=>buildArrangementWorkflow({...s,cleanup:'unknown'},id));
});
test('mastered arrangements balance stems before mixing and export the same master as MP3 and lossless FLAC',()=>{
  const graph=buildArrangementWorkflow({workflow_version:3,cleanup:'preserve',seconds:20,change:'balanced',brief:'Acoustic accompaniment',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`},id);
  const mix=Object.values(graph).find(n=>n.class_type==='PhotoStudioArrangementMix');assert.equal(mix.inputs.backing_db,0);assert.equal(mix.inputs.preserve_rate,true);
  for(const kind of ['vocals','backing']){const master=graph[mix.inputs[kind][0]];assert.equal(master.class_type,'PhotoStudioArrangementMaster');assert.equal(master.inputs.target_lufs,-16);}
  assert.equal(graph[graph['10'].inputs.audio[0]].class_type,'PhotoStudioArrangementMaster');
  assert.deepEqual(graph['10'].inputs.audio,graph['12'].inputs.audio);assert.deepEqual(graph['11'].inputs.audio,graph['13'].inputs.audio);assert.equal(graph['12'].class_type,'SaveAudio');assert.equal(graph['13'].class_type,'SaveAudio');
});
test('clarity renders use the full Turbo cover schedule and transparent mastering',()=>{
  const descriptions=new Set();
  for(const change of ['subtle','balanced','bold']){
    const graph=buildArrangementWorkflow({workflow_version:4,cleanup:'preserve',seconds:130,change,brief:'Acoustic accompaniment',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`},id);
    for(const sampler of Object.values(graph).filter(n=>n.class_type==='KSampler')){
      assert.equal(sampler.inputs.steps,8);assert.equal(sampler.inputs.denoise,1);assert.equal(sampler.inputs.cfg,1);
      const reference=graph[sampler.inputs.positive[0]];assert.equal(reference.class_type,'ReferenceTimbreAudio');assert.deepEqual(reference.inputs.latent,sampler.inputs.latent_image);assert.equal(graph[reference.inputs.latent[0]].class_type,'VAEEncodeAudio');
    }
    for(const master of Object.values(graph).filter(n=>n.class_type==='PhotoStudioArrangementMaster'))assert.equal(master.inputs.mode,'transparent');
    assert.ok(!Object.values(graph).some(n=>n.class_type==='PhotoStudioSeparateVocals'));
    descriptions.add(Object.values(graph).find(n=>n.class_type==='PhotoStudioArrangementText').inputs.description);
    assert.equal(graph['12'].class_type,'SaveAudio');assert.equal(graph['13'].class_type,'SaveAudio');
  }
  assert.equal(descriptions.size,3);
});
test('arrangement jobs are private, durable, idempotent, snapshot the brief and retain original source bytes',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'arrangement-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const source='22222222-2222-4222-a222-222222222222.audio',stemId='33333333-3333-4333-a333-333333333333';
  const project={id,user_id:1,config_json:{brief:'Quiet piano and acoustic guitar',lyrics:'Reviewed original lyrics',tracks:{source:{file:source,seconds:20,name:'My song.mp3',extension:'mp3'}}}};
  const separated={result_json:{vocals:{file:stemId+'-vocals.mp3',extension:'mp3'},instrumental:{file:stemId+'-instrumental.mp3',extension:'mp3'}}};
  await fs.mkdir(path.join(directory,id));for(const file of [source,stemId+'-vocals.mp3',stemId+'-instrumental.mp3'])await fs.writeFile(path.join(directory,id,file),'original uploaded material');
  const rows=new Map(),submitted=[];let mode='running',duration=20,haveStems=true;
  async function query(sql,args=[]){
    if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===id&&args[1]===1?[structuredClone(project)]:[])]];
    if(sql.includes('FROM audio_remix_separations'))return [[...(haveStems?[separated]:[])]];
    if(sql.startsWith('SELECT id FROM users'))return [[{id:1}]];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(r=>r.user_id===args[0]&&['pending','queued'].includes(r.state)).length}]];
    if(sql.startsWith('SELECT')){let result=[...rows.values()];if(sql.includes('request_key'))result=result.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);else if(sql.includes('project_id ='))result=result.filter(r=>r.project_id===args[0]&&r.user_id===args[1]).reverse().slice(0,1);else result=result.filter(r=>r.id===args[0]&&r.user_id===args[1]);return [result.map(r=>({...r}))];}
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_slot:args[4],source_file:args[5],source_name:args[6],config_json:args[7],created_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){const key=sql.includes("state = 'queued',")?args[0]:args[1],row=rows.get(key);if(sql.includes("state = 'queued',")){if(row.state!=='pending')return [{affectedRows:0}];row.state='queued';row.submitted_at=new Date();}else if(sql.includes("state = 'done'")){row.state='done';row.result_json=args[0];}else{row.state='failed';row.error=args[0];}return [{affectedRows:1}];}throw new Error(sql);
  }
  const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
  const nodes=Object.fromEntries(['PhotoStudioArrangementMaster','SaveAudio','KSampler','VAEDecodeAudio','SaveAudioMP3','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','PhotoStudioArrangementMetadata','PhotoStudioArrangementText','PhotoStudioFitAudio','PhotoStudioCrossfadeAudio','PhotoStudioArrangementMix','PhotoStudioSeparateVocals','ReferenceTimbreAudio','VAEEncodeAudio'].map(n=>[n,{}]));
  nodes.UNETLoader={input:{required:{unet_name:[['acestep_v1.5_turbo.safetensors']]}}};nodes.DualCLIPLoader={input:{required:{clip_name1:[['qwen_0.6b_ace15.safetensors','qwen_1.7b_ace15.safetensors']]}}};nodes.VAELoader={input:{required:{vae_name:[['ace_1.5_vae.safetensors']]}}};
  const client={get:async (url,options)=>{
    if(url==='/object_info')return {data:nodes};if(url==='/view')return {data:Buffer.concat([Buffer.from(options?.params?.filename?.endsWith('.flac')?'fLaC':'ID3'),Buffer.alloc(200)])};
    if(url==='/queue')return {data:{queue_running:submitted.map(r=>[0,r.prompt_id]),queue_pending:[]}};
    const job=url.split('/').pop();return {data:mode==='running'?{}:{[job]:{status:{completed:true},outputs:{'10':{audio:[{filename:'song_00001.mp3',subfolder:mode==='invalid'?'../other':`studio-arrange-${job}`,type:'output'}]},'11':{audio:[{filename:'backing_00001.mp3',subfolder:`studio-arrange-${job}`,type:'output'}]},'12':{audio:[{filename:'song_lossless_00001.flac',subfolder:`studio-arrange-${job}`,type:'output'}]},'13':{audio:[{filename:'backing_lossless_00001.flac',subfolder:`studio-arrange-${job}`,type:'output'}]}}}}};
  },post:async(url,body)=>{if(url==='/upload/image')return {data:{name:body.getBuffer().toString().match(/filename="([^"]+)"/)[1],type:'input',subfolder:''}};if(url==='/history')return {data:{}};submitted.push(body);return {data:{prompt_id:body.prompt_id}};}};
  const deps={db,client,directory,execute:async()=>({stdout:JSON.stringify({format:{duration}})})};let controller=createRemixArrangementController(deps);
  const invoke=async(action,body={},user=1,kind='song')=>{const res={code:200,status(n){this.code=n;return this;},json(v){this.body=v;return this;},set(){return this;},type(){return this;},attachment(){return this;},sendFile(file){this.file=file;return this;}};await controller[action]({params:{id,job:[...rows.keys()].at(-1),kind},user:{id:user},query:{},body},res);return res;};
  const request={request_key:'44444444-4444-4444-a444-444444444444',change:'balanced',vocal_db:0};
  assert.equal((await invoke('start',{...request,cleanup:'unknown'})).code,422);
  assert.equal((await invoke('start',request,2)).code,404);haveStems=false;assert.equal((await invoke('start',request)).code,422);haveStems=true;
  project.config_json.tracks.vocals={file:'88888888-8888-4888-a888-888888888888.audio',seconds:390};
  project.config_json.tracks.backing={file:'99999999-9999-4999-a999-999999999999.audio'};
  haveStems=false;const mismatch=await invoke('start',request);assert.equal(mismatch.code,422);assert.match(mismatch.body.message,/Separate vocals/);assert.equal(submitted.length,0);haveStems=true;
  assert.equal((await invoke('start',request)).code,202);const chosen=JSON.parse([...rows.values()][0].config_json).inputs;assert.equal(chosen.vocals.file,stemId+'-vocals.mp3');assert.equal(chosen.backing.file,stemId+'-instrumental.mp3');assert.equal(project.config_json.tracks.vocals.seconds,390);delete project.config_json.tracks.vocals;delete project.config_json.tracks.backing;assert.equal(submitted.length,1);assert.equal((await invoke('start',request)).code,200);assert.equal(submitted.length,1);
  assert.equal(JSON.parse([...rows.values()][0].config_json).cleanup,'preserve');assert.equal(JSON.parse([...rows.values()][0].config_json).workflow_version,4);assert.equal(JSON.parse([...rows.values()][0].config_json).backing_db,0);
  assert.equal((await invoke('start',{...request,cleanup:'remove-vocals'})).code,409);assert.equal((await invoke('start',{...request,backing_db:-6})).code,409);
  assert.equal((await invoke('start',{...request,request_key:'55555555-5555-4555-a555-555555555555'})).code,429);
  project.config_json.brief='A newer unsaved direction';assert.equal((await invoke('start',request)).code,409);
  controller=createRemixArrangementController(deps);mode='done';const result=(await invoke('status')).body.arrangement;assert.equal(result.state,'done');assert.equal(result.settings.brief,'Quiet piano and acoustic guitar');assert.equal(result.settings.inputs,undefined);assert.ok(result.result.song.url.endsWith('/song'));assert.ok(result.result.backing.url.endsWith('/backing'));assert.equal(submitted.length,1);assert.ok(result.result.backing_flac.url.endsWith('/backing_flac'));assert.ok((await invoke('file',{},1,'backing_flac')).file.endsWith('-backing_flac.flac'));assert.equal((await invoke('file',{},2,'backing_flac')).code,404);
  assert.equal((await invoke('file',{},2)).code,404);assert.ok((await invoke('file')).file.endsWith('-song.mp3'));assert.ok((await invoke('file',{},1,'backing')).file.endsWith('-backing.mp3'));assert.equal((await fs.readFile(path.join(directory,id,source))).toString(),'original uploaded material');assert.equal(project.config_json.lyrics,'Reviewed original lyrics');assert.deepEqual(Object.keys(project.config_json.tracks),['source']);
  mode='running';const retry={...request,request_key:'66666666-6666-4666-a666-666666666666'};assert.equal((await invoke('start',retry)).code,202);mode='invalid';assert.equal((await invoke('status')).body.arrangement.state,'failed');assert.equal((await invoke('file')).code,404);
  mode='running';assert.equal((await invoke('start',{...request,request_key:'77777777-7777-4777-a777-777777777777'})).code,202);mode='done';duration=4;assert.equal((await invoke('status')).body.arrangement.state,'failed');
});
