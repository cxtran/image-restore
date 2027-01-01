const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {buildArrangementWorkflow}=require('../utils/remixArrangementWorkflow');
const {createRemixArrangementController}=require('../controllers/remixArrangementController');
const id='11111111-1111-4111-a111-111111111111';

test('voice-only mixes a newly performed vocal with the unchanged instrumental input',()=>{
  const settings={mode:'voice-only',workflow_version:9,voice_choice:'ai:clear-tenor',language:'en',seconds:20,change:'subtle',cleanup:'preserve',brief:'Replace vocal tone; follow the supplied recording.',lyrics:'User supplied fixture',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  const graph=buildArrangementWorkflow(settings,id),nodes=Object.values(graph);
  const mix=nodes.find(node=>node.class_type==='PhotoStudioArrangementMix');
  assert.deepEqual(mix.inputs.backing,['5',0]);assert.equal(graph['5'].inputs.audio,settings.backingAudio);
  assert.equal(graph[mix.inputs.vocals[0]].class_type,'PhotoStudioSeparateVocals');assert.equal(mix.inputs.vocals[1],0);
  assert.deepEqual(graph['11'].inputs.audio,['5',0]);assert.deepEqual(graph['13'].inputs.audio,['5',0]);
  assert.ok(nodes.filter(node=>node.class_type==='TrimAudioDuration').every(node=>node.inputs.audio[0]==='6'));
  assert.throws(()=>buildArrangementWorkflow({...settings,voice_choice:'auto'},id),/explicit voice/);
  assert.throws(()=>buildArrangementWorkflow({...settings,workflow_version:8},id),/version 9/);
});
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
  const rows=new Map(),submitted=[],viewed=[];let mode='running',duration=20,haveStems=true,transcriptRows=[],downloadGate=null;
  async function query(sql,args=[]){
    if(sql.includes('FROM audio_remix_transcriptions')){assert.equal(args[0],id);assert.equal(args[1],1);return [structuredClone(transcriptRows)];}
    if(sql.includes('FROM audio_remix_projects'))return [[...(args[0]===id&&args[1]===1?[structuredClone(project)]:[])]];
    if(sql.includes('FROM audio_remix_separations'))return [[...(haveStems?[separated]:[])]];
    if(sql.startsWith('SELECT id FROM users'))return [[{id:1}]];
    if(sql.startsWith('SELECT * FROM audio_remix_arrangements WHERE user_id = ? AND state IN'))return [[...rows.values()].filter(row=>row.user_id===args[0]&&['pending','queued'].includes(row.state)).map(row=>({...row}))];
    if(sql.startsWith('SELECT COUNT'))return [[{count:[...rows.values()].filter(r=>r.user_id===args[0]&&['pending','queued'].includes(r.state)).length}]];
    if(sql.startsWith('SELECT')){let result=[...rows.values()];if(sql.includes('request_key'))result=result.filter(r=>r.user_id===args[0]&&r.request_key===args[1]);else if(sql.includes('project_id ='))result=result.filter(r=>r.project_id===args[0]&&r.user_id===args[1]).reverse().sort((a,b)=>sql.includes('ORDER BY state IN')?Number(['pending','queued'].includes(b.state))-Number(['pending','queued'].includes(a.state)):0).slice(0,1);else result=result.filter(r=>r.id===args[0]&&r.user_id===args[1]);return [result.map(r=>({...r}))];}
    if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],user_id:args[1],project_id:args[2],request_key:args[3],state:'pending',source_slot:args[4],source_file:args[5],source_name:args[6],config_json:args[7],created_at:new Date()});return [{affectedRows:1}];}
    if(sql.startsWith('UPDATE')){const key=sql.includes("state = 'queued',")?args[0]:args[1],row=rows.get(key);if(sql.includes("state = 'queued',")){if(row.state!=='pending')return [{affectedRows:0}];row.state='queued';row.submitted_at=new Date();}else if(sql.includes("state = 'done'")){row.state='done';row.result_json=args[0];}else{row.state='failed';row.error=args[0];}return [{affectedRows:1}];}throw new Error(sql);
  }
  const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
  const nodes=Object.fromEntries(['PhotoStudioCoverText','PhotoStudioArrangementMaster','SaveAudio','KSampler','VAEDecodeAudio','SaveAudioMP3','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','PhotoStudioArrangementMetadata','PhotoStudioArrangementText','PhotoStudioFitAudio','PhotoStudioCrossfadeAudio','PhotoStudioArrangementMix','PhotoStudioSeparateVocals','ReferenceTimbreAudio','VAEEncodeAudio'].map(n=>[n,{}]));
  nodes.PhotoStudioCrossfadeAudio={input:{required:{seconds:['FLOAT',{min:0}]}}};
  nodes.PhotoStudioCoverText={input:{optional:{language:[['unknown','en','vi']]}}};
  nodes.UNETLoader={input:{required:{unet_name:[['acestep_v1.5_turbo.safetensors']]}}};nodes.DualCLIPLoader={input:{required:{clip_name1:[['qwen_0.6b_ace15.safetensors','qwen_1.7b_ace15.safetensors']]}}};nodes.VAELoader={input:{required:{vae_name:[['ace_1.5_vae.safetensors']]}}};
  const client={get:async (url,options)=>{
    if(url==='/view'){viewed.push(options?.params?.filename);if(downloadGate){options.onDownloadProgress?.({loaded:250,total:1000});await downloadGate;}}
    if(url==='/object_info')return {data:nodes};if(url==='/view')return {data:Buffer.concat([Buffer.from(options?.params?.filename?.endsWith('.flac')?'fLaC':'ID3'),Buffer.alloc(200)])};
    if(url==='/queue')return {data:{queue_running:submitted.map(r=>[0,r.prompt_id]),queue_pending:[]}};
    if(mode==='offline'&&url.startsWith('/history/'))throw Error('History temporarily unavailable');
    const job=url.split('/').pop();return {data:mode==='running'?{}:{[job]:{status:{completed:true},outputs:{'10':{audio:[{filename:'song_00001.mp3',subfolder:mode==='invalid'?'../other':`studio-arrange-${job}`,type:'output'}]},'11':{audio:[{filename:'backing_00001.mp3',subfolder:`studio-arrange-${job}`,type:'output'}]},'12':{audio:[{filename:'song_lossless_00001.flac',subfolder:`studio-arrange-${job}`,type:'output'}]},'13':{audio:[{filename:'backing_lossless_00001.flac',subfolder:`studio-arrange-${job}`,type:'output'}]}}}}};
  },post:async(url,body)=>{if(url==='/upload/image')return {data:{name:body.getBuffer().toString().match(/filename="([^"]+)"/)[1],type:'input',subfolder:''}};if(url==='/history')return {data:{}};submitted.push(body);return {data:{prompt_id:body.prompt_id}};}};
  const referenceId='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',voiceUploads=[];
  const voices={owned:async(reference,user)=>{if(reference!==referenceId||user!==1)throw Object.assign(new Error('Voice reference not found'),{status:404});return {id:reference,name:'My voice'};},sendToComfy:async(reference,user,job)=>{await voices.owned(reference,user);voiceUploads.push({reference,user,job});return `studio-voice-${job}.wav`;}};
  const deps={db,client,directory,voices,execute:async()=>({stdout:JSON.stringify({format:{duration}})})};let controller=createRemixArrangementController(deps);
  const invoke=async(action,body={},user=1,kind='song')=>{const res={code:200,status(n){this.code=n;return this;},json(v){this.body=v;return this;},set(){return this;},type(){return this;},attachment(){return this;},sendFile(file){this.file=file;return this;}};await controller[action]({params:{id,job:[...rows.keys()].at(-1),kind},user:{id:user},query:{},body},res);return res;};
  const request={request_key:'44444444-4444-4444-a444-444444444444',change:'balanced',vocal_db:0};
  assert.deepEqual((await invoke('models')).body.models.map(model=>model.id),['ace-step-1.5']);
  assert.equal((await invoke('start',{...request,model:'unknown-engine'})).code,422);
  assert.equal((await invoke('start',{...request,model:'ace-step-1.5-xl-turbo'})).code,503);
  assert.equal((await invoke('start',{...request,cleanup:'unknown'})).code,422);
  assert.equal((await invoke('start',request,2)).code,404);haveStems=false;assert.equal((await invoke('start',request)).code,422);haveStems=true;
  project.config_json.tracks.vocals={file:'88888888-8888-4888-a888-888888888888.audio',seconds:390};
  project.config_json.tracks.backing={file:'99999999-9999-4999-a999-999999999999.audio'};
  haveStems=false;const mismatch=await invoke('start',request);assert.equal(mismatch.code,422);assert.match(mismatch.body.message,/Separate vocals/);assert.equal(submitted.length,0);haveStems=true;
  assert.equal((await invoke('start',request)).code,202);const chosen=JSON.parse([...rows.values()][0].config_json).inputs;assert.equal(chosen.vocals.file,stemId+'-vocals.mp3');assert.equal(chosen.backing.file,stemId+'-instrumental.mp3');assert.equal(project.config_json.tracks.vocals.seconds,390);delete project.config_json.tracks.vocals;delete project.config_json.tracks.backing;assert.equal(submitted.length,1);assert.equal((await invoke('start',request)).code,200);assert.equal(submitted.length,1);
  assert.equal(JSON.parse([...rows.values()][0].config_json).cleanup,'preserve');assert.equal(JSON.parse([...rows.values()][0].config_json).workflow_version,8);assert.equal(JSON.parse([...rows.values()][0].config_json).backing_db,0);
  assert.equal((await invoke('start',{...request,cleanup:'remove-vocals'})).code,409);assert.equal((await invoke('start',{...request,backing_db:-6})).code,409);
  assert.equal((await invoke('start',{...request,model:'ace-step-1.5-xl-sft'})).code,409);
  const activeResponse=await invoke('start',{...request,request_key:'55555555-5555-4555-a555-555555555555'});assert.equal(activeResponse.code,409);assert.equal(activeResponse.body.active_project.id,id);assert.equal(activeResponse.body.active_arrangement.id,[...rows.keys()][0]);assert.equal(submitted.length,1);
  project.config_json.brief='A newer unsaved direction';assert.equal((await invoke('start',request)).code,409);
  controller=createRemixArrangementController(deps);mode='done';const result=(await invoke('status')).body.arrangement;assert.equal(result.state,'done');assert.equal(result.settings.brief,'Quiet piano and acoustic guitar');assert.equal(result.settings.inputs,undefined);assert.ok(result.result.song.url.endsWith('/song'));assert.ok(result.result.backing.url.endsWith('/backing'));assert.equal(submitted.length,1);assert.ok(result.result.backing_flac.url.endsWith('/backing_flac'));assert.ok((await invoke('file',{},1,'backing_flac')).file.endsWith('-backing_flac.flac'));assert.equal((await invoke('file',{},2,'backing_flac')).code,404);
  assert.equal((await invoke('file',{},2)).code,404);assert.ok((await invoke('file')).file.endsWith('-song.mp3'));assert.ok((await invoke('file',{},1,'backing')).file.endsWith('-backing.mp3'));assert.equal((await fs.readFile(path.join(directory,id,source))).toString(),'original uploaded material');assert.equal(project.config_json.lyrics,'Reviewed original lyrics');assert.deepEqual(Object.keys(project.config_json.tracks),['source']);
  mode='running';const retry={...request,request_key:'66666666-6666-4666-a666-666666666666'};assert.equal((await invoke('start',retry)).code,202);mode='invalid';assert.equal((await invoke('status')).body.arrangement.state,'failed');assert.equal((await invoke('file')).code,404);
  mode='running';assert.equal((await invoke('start',{...request,request_key:'77777777-7777-4777-a777-777777777777'})).code,202);mode='done';duration=4;assert.equal((await invoke('status')).body.arrangement.state,'failed');
  haveStems=false;duration=20;mode='running';
  const coverRequest={...request,mode:'cover',language:'en',request_key:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'};
  delete nodes.PhotoStudioCoverText;
  const unavailable=await invoke('start',coverRequest);assert.equal(unavailable.code,503);assert.match(unavailable.body.message,/PhotoStudioCoverText/);
  nodes.PhotoStudioCoverText={input:{optional:{language:[['unknown','en','vi']]}}};
  const cover=await invoke('start',coverRequest);assert.equal(cover.code,202);assert.equal(cover.body.arrangement.settings.mode,'cover');
  const snapshot=JSON.parse([...rows.values()].at(-1).config_json);assert.equal(snapshot.inputs.backing.file,source);assert.equal(snapshot.inputs.vocals.file,source);assert.equal(snapshot.lyrics,project.config_json.lyrics);
  assert.ok(Object.values(submitted.at(-1).prompt).some(n=>n.class_type==='PhotoStudioCoverText'));
  assert.ok(!Object.values(submitted.at(-1).prompt).some(n=>n.class_type==='PhotoStudioArrangementMix'));
  assert.equal((await invoke('start',coverRequest)).code,200);
  project.config_json.lyrics='Changed lyrics';assert.equal((await invoke('start',coverRequest)).code,409);
  mode='done';assert.equal((await invoke('status')).body.arrangement.state,'done');
  mode='running';
  const voiceRequest={...coverRequest,voice_choice:'reference:'+referenceId,request_key:'cccccccc-cccc-4ccc-cccc-cccccccccccc'};
  const before=submitted.length;
  assert.equal((await invoke('start',{...voiceRequest,voice_choice:'ai:unknown'})).code,422);
  assert.equal((await invoke('start',{...voiceRequest,voice_choice:'reference:dddddddd-dddd-4ddd-dddd-dddddddddddd'})).code,404);assert.equal(submitted.length,before);
  assert.equal((await invoke('start',{...voiceRequest,language:'unknown'})).code,422);
  assert.equal((await invoke('start',{...voiceRequest,language:'unsupported'})).code,422);
  const originalLyrics=project.config_json.lyrics;project.config_json.lyrics='';assert.equal((await invoke('start',voiceRequest)).code,422);project.config_json.lyrics=originalLyrics;
  const voiceJob=await invoke('start',voiceRequest);assert.equal(voiceJob.code,202);assert.equal(voiceJob.body.arrangement.settings.voice_reference_id,referenceId);
  const voiceSnapshot=JSON.parse([...rows.values()].at(-1).config_json);assert.equal(voiceSnapshot.voice_choice,voiceRequest.voice_choice);assert.equal(voiceSnapshot.voice_reference_id,referenceId);assert.equal(voiceSnapshot.language,'en');
  assert.equal(voiceUploads.length,1);assert.equal(voiceUploads[0].user,1);assert.equal(voiceUploads[0].job,voiceJob.body.arrangement.id);
  assert.ok(Object.values(submitted.at(-1).prompt).some(n=>n.class_type==='LoadAudio'&&n.inputs.audio===`studio-voice-${voiceJob.body.arrangement.id}.wav`));
  assert.equal((await invoke('start',voiceRequest)).code,200);assert.equal(voiceUploads.length,1);
  assert.equal((await invoke('start',{...voiceRequest,voice_choice:'ai:warm-alto'})).code,409);assert.equal((await invoke('start',{...voiceRequest,language:'vi'})).code,409);
  controller=createRemixArrangementController(deps);assert.equal((await invoke('status')).body.arrangement.state,'queued');assert.equal(voiceUploads.length,1);
  mode='done';assert.equal((await invoke('status')).body.arrangement.state,'done');
  mode='running';const presetJob=await invoke('start',{...coverRequest,voice_choice:'ai:warm-alto',request_key:'eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee'});assert.equal(presetJob.code,202);
  assert.match(Object.values(submitted.at(-1).prompt).find(n=>n.class_type==='PhotoStudioCoverText').inputs.description,/Warm female alto/);assert.equal(voiceUploads.length,1);
  mode='done';await invoke('status');mode='running';duration=130;project.config_json.tracks.source.seconds=130;
  const lines=['Tiếng Việt có dấu.','Đọc rõ từng âm.','Giữ nguyên chữ viết.','Không thêm từ mới.','Dòng cuối để kiểm tra.'];project.config_json.lyrics=lines.join('\n');
  const timedResult={language:'vi',timing:'chunk',segments:lines.map((text,i)=>({text,start:i*30,end:Math.min(130,(i+1)*30)}))};
  transcriptRows=[{id:referenceId,source_slot:'source',source_file:'not-the-current-source.audio',result_json:timedResult},{id:referenceId,source_slot:'source',source_file:source,result_json:timedResult}];
  Object.assign(project.config_json,{content:'Keep all reviewed words and the source timeline.',style_prompt:'Gentle Vietnamese bolero',style_id:'bolero',instrument_mode:'custom',instruments:['piano','nylon-guitar']});
  const timed=await invoke('start',{...coverRequest,language:'vi',request_key:'ffffffff-ffff-4fff-afff-ffffffffffff'});assert.equal(timed.code,202);assert.equal(timed.body.arrangement.settings.lyrics_timing,'transcript-windows');assert.equal(timed.body.arrangement.settings.lyrics_segments.length,5);
  assert.deepEqual(Object.values(submitted.at(-1).prompt).filter(n=>n.class_type==='PhotoStudioCoverText').map(n=>n.inputs.lyrics),[lines.slice(0,2).join('\n'),lines.slice(2,4).join('\n'),lines[4]]);
  assert.deepEqual(timed.body.arrangement.settings.instruments,['nylon-guitar','piano']);assert.equal(timed.body.arrangement.settings.content,project.config_json.content);assert.equal(timed.body.arrangement.settings.seconds,130);
  assert.ok(Object.values(submitted.at(-1).prompt).filter(n=>n.class_type==='PhotoStudioCoverText').every(n=>n.inputs.description.includes('Main instrument selection:')));
  const confirmed=(await invoke('status')).body.arrangement;assert.equal(confirmed.phase,'running');assert.ok(confirmed.checked_at);assert.ok(confirmed.submitted_at);
  transcriptRows=[];assert.equal((await invoke('start',{...coverRequest,language:'vi',request_key:'ffffffff-ffff-4fff-afff-ffffffffffff'})).code,200);
  mode='done';await invoke('status');mode='running';duration=20;project.config_json.tracks.source.seconds=20;
  project.config_json.lyrics='Reviewed supplied words';project.config_json.brief='';haveStems=false;
  const voiceOnlyRequest={...coverRequest,mode:'voice-only',voice_choice:'ai:clear-tenor',change:'bold',cleanup:'remove-vocals',request_key:'abababab-abab-4bab-abab-abababababab'};
  const priorSubmissions=submitted.length;
  assert.equal((await invoke('start',{...voiceOnlyRequest,voice_choice:'auto'})).code,422);
  assert.equal((await invoke('start',voiceOnlyRequest)).code,422,'Voice only needs the matching instrumental');
  assert.equal(submitted.length,priorSubmissions);
  project.config_json.tracks.backing={file:stemId+'-instrumental.mp3',seconds:20,source_file:'older-source.audio',extension:'mp3'};
  assert.equal((await invoke('start',voiceOnlyRequest)).code,422,'A stale instrumental must never be retained');
  delete project.config_json.tracks.backing;haveStems=true;
  const onlyVoice=await invoke('start',voiceOnlyRequest);assert.equal(onlyVoice.code,202);
  const onlySnapshot=JSON.parse([...rows.values()].at(-1).config_json),onlyGraph=submitted.at(-1).prompt;
  assert.equal(onlySnapshot.mode,'voice-only');assert.equal(onlySnapshot.workflow_version,9);
  assert.equal(onlySnapshot.inputs.vocals.file,source);assert.equal(onlySnapshot.inputs.backing.file,stemId+'-instrumental.mp3');
  assert.equal(onlySnapshot.change,'subtle');assert.equal(onlySnapshot.cleanup,'preserve');
  assert.deepEqual(onlyGraph['13'].inputs.audio,['5',0]);
  assert.deepEqual(Object.values(onlyGraph).find(node=>node.class_type==='PhotoStudioArrangementMix').inputs.backing,['5',0]);
  assert.ok(Object.values(onlyGraph).filter(node=>node.class_type==='PhotoStudioCoverText').every(node=>!node.inputs.description.includes('Main instrument selection:')));
  assert.equal((await invoke('start',voiceOnlyRequest)).code,200);assert.equal(submitted.length,priorSubmissions+1);
  assert.equal((await invoke('start',{...voiceOnlyRequest,mode:'cover'})).code,409);
  mode='done';assert.equal((await invoke('status')).body.arrangement.state,'done');
  assert.equal((await fs.readFile(path.join(directory,id,stemId+'-instrumental.mp3'))).toString(),'original uploaded material');
  const ghostId='edededed-eded-4ded-aded-edededededed';
  const priorRow=[...rows.values()].at(-1);
  rows.set(ghostId,{...priorRow,id:ghostId,state:'queued',created_at:new Date(Date.now()-180000),submitted_at:new Date(Date.now()-180000),request_key:'dededede-dede-4ede-adde-dededededede',result_json:null});
  const freshRequest={...voiceOnlyRequest,request_key:'acacacac-acac-4cac-acac-acacacacacac'};
  mode='offline';
  rows.set('aabbccdd-aabb-4ccd-abcd-aabbccddeeff',{...priorRow,id:'aabbccdd-aabb-4ccd-abcd-aabbccddeeff',state:'done',created_at:new Date()});
  assert.equal((await invoke('status')).body.arrangement.id,ghostId,'An older active job stays visible ahead of newer terminal jobs');
  const uncertain=await invoke('start',freshRequest);assert.equal(uncertain.code,409);assert.equal(rows.get(ghostId).state,'queued','An outage must not clear a possibly running job');
  const beforeRecovery=submitted.length;mode='running';
  const recovered=await invoke('start',freshRequest);assert.equal(recovered.code,202);
  assert.equal(rows.get(ghostId).state,'failed');assert.match(rows.get(ghostId).error,/no longer has this request/);
  assert.equal(submitted.length,beforeRecovery+1,'Only the new request is submitted; the stale request is never repeated');
  mode='done';await invoke('status');
  const finishedId='bcbcbcbc-bcbc-4cbc-acbc-bcbcbcbcbcbc';
  rows.set(finishedId,{...priorRow,id:finishedId,state:'queued',created_at:new Date(Date.now()-180000),submitted_at:new Date(Date.now()-180000),request_key:'cdcdcdcd-cdcd-4dcd-adcd-cdcdcdcdcdcd',result_json:null});
  const completedRecovery=await invoke('start',{...voiceOnlyRequest,request_key:'dcdcdcdc-dcdc-4cdc-acdc-dcdcdcdcdcdc'});
  assert.equal(completedRecovery.code,202);assert.equal(rows.get(finishedId).state,'done','Finished output is recovered before checking the account limit');
  let releaseDownloads;downloadGate=new Promise(resolve=>{releaseDownloads=resolve;});
  const saving=await invoke('status');assert.equal(saving.body.arrangement.phase,'saving');assert.match(saving.body.arrangement.status,/Downloading MP3 song/);assert.equal(saving.body.arrangement.progress,25);assert.equal(saving.body.arrangement.progress_scope,'transfer');assert.equal(saving.body.arrangement.transfer.loaded_bytes,250);
  const savingConflict=await invoke('start',{...voiceOnlyRequest,request_key:'efefefef-efef-4fef-afef-efefefefefef'});
  assert.equal(savingConflict.code,409);assert.equal(savingConflict.body.active_arrangement.phase,'saving');
  downloadGate=null;releaseDownloads();assert.equal((await invoke('status')).body.arrangement.state,'done');
  const partialId='cacacaca-caca-4aca-aaca-cacacacacaca';
  rows.set(partialId,{...priorRow,id:partialId,state:'queued',request_key:'babababa-baba-4aba-aaba-babababababa',result_json:null});
  await fs.writeFile(path.join(directory,id,partialId+'-song.mp3'),Buffer.concat([Buffer.from('ID3'),Buffer.alloc(200)]));
  await fs.writeFile(path.join(directory,id,partialId+'-backing.mp3'),Buffer.alloc(200));
  const beforeResume=viewed.length;
  assert.equal((await invoke('status')).body.arrangement.state,'done');
  assert.deepEqual(viewed.slice(beforeResume),['backing_00001.mp3','song_lossless_00001.flac','backing_lossless_00001.flac'],'Validated saved files are reused; corrupt or missing files are downloaded');





});

test('covers regenerate the full performance with source guidance, lyric sections and lossless exports',()=>{
  const settings={mode:'cover',workflow_version:4,cleanup:'preserve',seconds:130,change:'bold',brief:'Acoustic cover',lyrics:'First line\nSecond line\nThird line',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  const graph=buildArrangementWorkflow(settings,id),nodes=Object.values(graph);
  assert.ok(!nodes.some(n=>n.class_type==='PhotoStudioArrangementMix'));
  const texts=nodes.filter(n=>n.class_type==='PhotoStudioCoverText');assert.equal(texts.length,3);
  assert.equal(texts.map(n=>n.inputs.lyrics).join('\n'),settings.lyrics);
  assert.ok(texts.every(n=>!n.inputs.description.includes('Instrumental accompaniment only')));
  for(const sampler of nodes.filter(n=>n.class_type==='KSampler')){assert.equal(graph[sampler.inputs.positive[0]].class_type,'ReferenceTimbreAudio');assert.equal(sampler.inputs.denoise,1);}
  const song=graph[graph['10'].inputs.audio[0]];assert.equal(song.class_type,'PhotoStudioArrangementMaster');
  assert.deepEqual(graph['10'].inputs.audio,graph['12'].inputs.audio);assert.deepEqual(graph['11'].inputs.audio,graph['13'].inputs.audio);
  const separated=nodes.find(n=>n.class_type==='PhotoStudioSeparateVocals');assert.deepEqual(separated.inputs.audio,graph['10'].inputs.audio);
});

test('harmony-guided jobs retain source latents and estimate each section independently in both modes',()=>{
  for(const mode of ['cover','accompaniment'])for(const [change,denoise]of Object.entries({subtle:.2,balanced:.35,bold:.5})){
    const graph=buildArrangementWorkflow({mode,workflow_version:5,cleanup:'preserve',seconds:130,change,brief:'Acoustic version',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`},id);
    const samplers=Object.values(graph).filter(n=>n.class_type==='KSampler');assert.equal(samplers.length,3);
    for(const sampler of samplers){
      assert.equal(sampler.inputs.denoise,denoise);assert.equal(sampler.inputs.steps,16);
      const latent=sampler.inputs.latent_image;assert.equal(graph[latent[0]].class_type,'VAEEncodeAudio');
      const reference=graph[sampler.inputs.positive[0]];assert.deepEqual(reference.inputs.latent,latent);
      const text=graph[reference.inputs.conditioning[0]];assert.match(text.inputs.description,/Do not reharmonize or transpose/);
      const metadata=graph[text.inputs.metadata[0]];assert.equal(metadata.class_type,'PhotoStudioArrangementMetadata');
      assert.deepEqual(metadata.inputs.audio,graph[latent[0]].inputs.audio);
    }
    assert.deepEqual(graph['10'].inputs.audio,graph['12'].inputs.audio);assert.deepEqual(graph['11'].inputs.audio,graph['13'].inputs.audio);
    for(const master of Object.values(graph).filter(n=>n.class_type==='PhotoStudioArrangementMaster'))assert.equal(master.inputs.mode,'transparent');
  }
});

test('cover AI styles and references guide timbre while the source retains the harmonic timeline',()=>{
  const choices=require('../public/cover-voices');
  const settings={mode:'cover',workflow_version:5,cleanup:'preserve',seconds:130,change:'balanced',brief:'Acoustic cover',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  assert.throws(()=>choices.validate('ai:unknown'),{status:422});assert.throws(()=>choices.validate('reference:../../file'),{status:422});
  for(const preset of choices.presets){const graph=buildArrangementWorkflow({...settings,voice_choice:'ai:'+preset.id},id);for(const text of Object.values(graph).filter(n=>n.class_type==='PhotoStudioCoverText'))assert.ok(text.inputs.description.includes(preset.description));}
  const referenceAudio=`studio-voice-${id}.wav`,voice_choice='reference:'+id;
  const graph=buildArrangementWorkflow({...settings,voice_choice,referenceAudio},id);
  for(const sampler of Object.values(graph).filter(n=>n.class_type==='KSampler')){
    const voice=graph[graph[sampler.inputs.positive[0]].inputs.latent[0]],source=graph[sampler.inputs.latent_image[0]];
    assert.equal(voice.class_type,'VAEEncodeAudio');assert.equal(graph[voice.inputs.audio[0]].inputs.audio,referenceAudio);
    assert.equal(graph[source.inputs.audio[0]].class_type,'TrimAudioDuration');assert.notDeepEqual(source.inputs.audio,voice.inputs.audio);assert.equal(sampler.inputs.denoise,.35);
  }
  assert.equal(Object.values(graph).filter(n=>n.class_type==='LoadAudio'&&n.inputs.audio===referenceAudio).length,1);
  assert.throws(()=>buildArrangementWorkflow({...settings,voice_choice},id),/Missing cover voice reference/);
  assert.throws(()=>buildArrangementWorkflow({...settings,voice_choice,referenceAudio:'../other.wav'},id),/Invalid cover voice reference/);
  const backing=buildArrangementWorkflow({...settings,mode:'accompaniment',voice_choice:'ai:warm-alto'},id);assert.ok(!Object.values(backing).filter(n=>n.class_type==='PhotoStudioArrangementText').some(n=>n.inputs.description.includes('Warm female alto')));
});

test('language-guided covers pin the original language for every section without changing the lyrics',()=>{
  const id='11111111-1111-4111-a111-111111111111';
  const settings={mode:'cover',workflow_version:6,language:'vi',voice_choice:'ai:warm-alto',cleanup:'preserve',seconds:130,change:'balanced',brief:'Acoustic cover',lyrics:'First line\nSecond line\nThird line',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  const graph=buildArrangementWorkflow(settings,id),texts=Object.values(graph).filter(n=>n.class_type==='PhotoStudioCoverText');
  assert.equal(texts.length,3);for(const text of texts){assert.equal(text.inputs.language,'vi');assert.match(text.inputs.description,/Sing only in Vietnamese/);assert.match(text.inputs.description,/do not translate or invent words/);}
  assert.equal(texts.map(n=>n.inputs.lyrics).join('\n'),settings.lyrics);
  assert.ok(Object.values(graph).filter(n=>n.class_type==='KSampler').every(n=>n.inputs.denoise===.35));
  const legacy=buildArrangementWorkflow({...settings,workflow_version:5},id);assert.ok(Object.values(legacy).filter(n=>n.class_type==='PhotoStudioCoverText').every(n=>!Object.hasOwn(n.inputs,'language')));
});

test('new Bold style transforms have more freedom while archived jobs retain their original schedules',()=>{
  const context={window:{}};require('node:vm').runInNewContext(require('node:fs').readFileSync(require('node:path').join(__dirname,'../public/music-templates.js'),'utf8'),context);const templates=context.window.PhotokiaMusicTemplates,bolero=templates.styles.find(style=>style.id==='bolero');assert.match(bolero.prompt,/4\/4 bass-and-chord/);
  const settings={workflow_version:7,mode:'cover',language:'vi',cleanup:'preserve',seconds:130,brief:templates.songPrompt(bolero)+' Custom direction: keep the keyboard sparse.',seed:51,vocal_db:0,backing_db:0,vocalsAudio:`studio-arrange-${id}-vocals.mp3`,backingAudio:`studio-arrange-${id}-backing.mp3`};
  for(const mode of ['cover','accompaniment'])for(const [change,denoise]of Object.entries({subtle:.2,balanced:.35,bold:.7})){
    const graph=buildArrangementWorkflow({...settings,mode,change},id);
    for(const sampler of Object.values(graph).filter(n=>n.class_type==='KSampler')){assert.equal(sampler.inputs.denoise,denoise);assert.equal(graph[sampler.inputs.latent_image[0]].class_type,'VAEEncodeAudio');}
    for(const text of Object.values(graph).filter(n=>['PhotoStudioCoverText','PhotoStudioArrangementText'].includes(n.class_type))){assert.ok(text.inputs.description.startsWith(settings.brief));assert.match(text.inputs.description,/adapt the accompaniment rhythm/);assert.match(text.inputs.description,/Do not reharmonize or transpose/);if(change==='bold')assert.match(text.inputs.description,/Rebuild the accompaniment groove/);if(mode==='cover')assert.equal(text.inputs.language,'vi');}
    assert.deepEqual(graph['10'].inputs.audio,graph['12'].inputs.audio);
  }
  const old=buildArrangementWorkflow({...settings,workflow_version:6,change:'bold'},id);assert.ok(Object.values(old).filter(n=>n.class_type==='KSampler').every(n=>n.inputs.denoise===.5));
});
