const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path');
const {createKaraokeAI}=require('../services/karaokeAI');
const {karaokeSettings}=require('../utils/karaoke');
const {createKaraokePromptController}=require('../controllers/karaokePromptController');
const {createRemixKaraokeController}=require('../controllers/remixKaraokeController');
const id='11111111-1111-4111-a111-111111111111',source='22222222-2222-4222-a222-222222222222.audio';
const response=()=>({code:200,status(code){this.code=code;return this;},json(body){this.body=body;return this;}});

test('automatic preparation reuses durable separation and transcription results without changing project words',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-auto-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const sourceFile=path.join(dir,'source.wav');await fs.writeFile(sourceFile,'user supplied fixture');
 const histories={},graphs=[],progress=[];
 const client={get:async url=>{if(url.startsWith('/history/'))return {data:histories[url.split('/').pop()]?{[url.split('/').pop()]:histories[url.split('/').pop()]}:{}};if(url==='/queue')return {data:{queue_running:[],queue_pending:[]}};if(url==='/view')return {data:Buffer.concat([Buffer.from('ID3'),Buffer.alloc(200)])};throw Error(url);},post:async(url,body)=>{
   if(url==='/upload/image')return {data:{name:'uploaded.wav',type:'input',subfolder:''}};
   graphs.push(body.prompt);const separation=body.prompt['2'].class_type==='PhotoStudioSeparateVocals';
   histories[body.prompt_id]={status:{completed:true},outputs:separation?{'3':{audio:[{filename:'vocals_00001.mp3',subfolder:'karaoke-auto-test',type:'output'}]},'4':{audio:[{filename:'instrumental_00001.mp3',subfolder:'karaoke-auto-test',type:'output'}]}}:{'3':{text:[JSON.stringify({segments:[{start:1,end:3,text:'User supplied fixture words'}]})]}}};return {data:{prompt_id:body.prompt_id}};
 }};
 const ai=createKaraokeAI({client,wait:async()=>{}}),settings=karaokeSettings({creation_mode:'automatic',video_style:'plain',word_timing:'line',language:'en'},5);
 assert.deepEqual(settings.cues,[]);const cache=path.join(dir,'cache');const prepared=await ai.prepareAutomatic(settings,{source:sourceFile},cache,(value,detail)=>progress.push(detail.phase));
 assert.equal(prepared.settings.cues[0].text,'User supplied fixture words');assert.ok(prepared.inputs.backing.endsWith('backing.mp3'));assert.equal(graphs.length,2);assert.ok(progress.includes('separation'));assert.ok(progress.includes('transcription'));
 assert.ok(graphs.every(graph=>!Object.values(graph).some(node=>/KSampler|TextGenerate|AceStep/.test(node.class_type))),'Preparation only edits/transcribes supplied audio');
 await ai.prepareAutomatic(settings,{source:sourceFile},cache);assert.equal(graphs.length,2,'Resume must not duplicate AI work');
 const controller=new AbortController();controller.abort();await assert.rejects(ai.prepareAutomatic(settings,{source:sourceFile},path.join(dir,'cancelled'),()=>{},{signal:controller.signal}));assert.equal(graphs.length,2);
 assert.equal(await fs.readFile(sourceFile,'utf8'),'user supplied fixture');
});

test('automatic export accepts missing backing/lyrics while manual export still requires preparation',async()=>{
 const rows=new Map(),project={id,user_id:1,name:'Test',config_json:{tracks:{source:{file:source,seconds:5}},arrangement:{language:'en'}}};
 const query=async(sql,args=[])=>{if(sql.includes('FROM audio_remix_projects'))return [[...(args[1]===1?[project]:[])]];if(sql.includes('FROM audio_remix_separations')||sql.includes('FROM audio_remix_transcriptions'))return [[]];if(sql.startsWith('SELECT id FROM'))return [[{id:1}]];if(sql.startsWith('SELECT COUNT'))return [[{count:0}]];if(sql.startsWith('SELECT'))return [[...rows.values()].filter(row=>sql.includes('request_key')?row.request_key===args[1]:row.id===args[0])];if(sql.startsWith('INSERT')){rows.set(args[0],{id:args[0],project_id:args[2],user_id:args[1],request_key:args[3],source_file:args[4],config_json:args[5],state:'pending'});return [{}];}throw Error(sql);};
 const db={query,getConnection:async()=>({query,beginTransaction:async()=>{},commit:async()=>{},rollback:async()=>{},release(){}})};
 const nodes={PhotoStudioSeparateVocals:{},PhotoStudioTranscribeLyrics:{input:{optional:{model:[['whisper-medium']]}}}};
 const controller=createRemixKaraokeController({db,renderer:{},client:{get:async()=>({data:nodes})}});
 const body={request_key:'33333333-3333-4333-a333-333333333333',creation_mode:'automatic',scene_style:'auto',scene_model:'auto',scene_video_model:'auto',video_style:'plain',scene_motion:'still',word_timing:'line'};
 let res=response();await controller.start({params:{id},user:{id:1},body:{...body,creation_mode:'manual'}},res);assert.equal(res.code,422);
 res=response();await controller.start({params:{id},user:{id:1},body},res);assert.equal(res.code,202);assert.equal(res.body.karaoke.settings.creation_mode,'automatic');assert.deepEqual(res.body.karaoke.settings.cues,[]);assert.equal(res.body.karaoke.settings.production_stage,'export');assert.equal(rows.size,1);
 res=response();await controller.start({params:{id},user:{id:1},body},res);assert.equal(res.code,200);assert.equal(rows.size,1);
 res=response();await controller.start({params:{id},user:{id:2},body},res);assert.equal(res.code,404);
});

test('visual prompt assistance is owner scoped, bounded and preserves its input',async()=>{
 let calls=0;const client={post:async(_url,body)=>{calls++;assert.match(body.messages[0].content,/Do not write lyrics/);assert.equal(JSON.parse(body.messages[1].content).visual_idea,'Rainy city, warm light');return {data:{message:{content:'A rainy city in warm cinematic light, with gentle natural movement.'}}};}};
 const controller=createKaraokePromptController({db:{query:async(_sql,args)=>[[...(args[1]===1?[{id,name:'Test'}]:[])]]},client});
 const req={params:{id},user:{id:1},body:{prompt:'Rainy city, warm light',theme:'auto',language:'en'}};let res=response();await controller(req,res);assert.equal(res.code,200);assert.match(res.body.suggestion,/cinematic/);assert.equal(req.body.prompt,'Rainy city, warm light');
 res=response();await controller({...req,user:{id:2}},res);assert.equal(res.code,404);assert.equal(calls,1);
 res=response();await controller({...req,body:{...req.body,prompt:'x'.repeat(801)}},res);assert.equal(res.code,422);assert.equal(calls,1);
});

test('automatic renderer exports a complete TV video after preparing missing materials',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-auto-render-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const exec=require('util').promisify(require('child_process').execFile),source=path.join(dir,'source.wav');
 await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-y',source],{windowsHide:true});
 let prepared=0;const ai={prepareAutomatic:async(settings,inputs,_cache,progress)=>{prepared++;assert.equal(inputs.backing,undefined);progress(9,{phase:'separation',label:'Preparing backing'});return {settings:{...settings,cues:[{start:.2,end:1.8,text:'Fixture captions'}]},inputs:{...inputs,backing:source,vocals:source}};}};
 const renderer=require('../services/karaokeRenderer').createKaraokeRenderer({ai}),settings=karaokeSettings({creation_mode:'automatic',production_version:1,video_style:'plain',word_timing:'line',scene_motion:'still',height:720,fps:6,cover_enabled:false},2),out=path.join(dir,'project','karaoke','job','attempt'),progress=[];
 const files=await renderer.render(settings,{source},out,(value)=>progress.push(value));assert.equal(prepared,1);
 for(const name of ['off','on','switchable']){assert.ok(files[name]);const meta=await renderer.probe(path.join(out,files[name]));assert.equal(meta.streams.find(stream=>stream.codec_type==='video').width,1280);assert.ok(Math.abs(Number(meta.format.duration)-2)<.3);}
 assert.match(await fs.readFile(path.join(out,files.lyrics),'utf8'),/Fixture captions/);assert.equal(JSON.parse(await fs.readFile(path.join(out,'effective-settings.json'),'utf8')).cues.length,1);
 assert.ok(progress.every((value,index)=>index===0||value>=progress[index-1]),'Overall progress must remain monotonic');
});

test('Auto animation prefers measured fast models and respects installed weights',()=>{
 const {resolveAutomaticOptions,chooseTheme}=require('../utils/karaokeAutomatic'),{buildVideoWorkflow}=require('../utils/videoWorkflow'),{buildGenerationWorkflow}=require('../utils/generationWorkflow'),nodes={};
 const graphs=['wan22-fast','wan22-5b','hunyuan15-photo'].map(model=>buildVideoWorkflow({model,prompt:'Inventory',referenceImage:'fixture.png',width:512,height:288,frames:17,seed:1},'check'));
 graphs.push(buildVideoWorkflow({model:'wan22-fast',prompt:'Inventory',width:512,height:288,frames:17,seed:1},'check'));
 graphs.push(buildGenerationWorkflow({model:'klein',prompt:'Inventory',width:512,height:288,seed:1},'check'));
 for(const graph of graphs)for(const node of Object.values(graph)){nodes[node.class_type]||={input:{required:{}}};for(const field of ['unet_name','ckpt_name','clip_name','clip_name1','clip_name2','vae_name','lora_name','weight_dtype'])if(field in node.inputs){nodes[node.class_type].input.required[field]||=[[]];const values=nodes[node.class_type].input.required[field][0];if(!values.includes(node.inputs[field]))values.push(node.inputs[field]);}}
 const body={video_style:'dynamic',scene_motion:'animated',scene_model:'auto',scene_video_model:'auto',scene_style:'auto'};
 assert.equal(resolveAutomaticOptions(body,nodes).scene_video_model,'wan22-comfy-i2v');
 const decoder=nodes.VAEDecode;delete nodes.VAEDecode;
 assert.ok(!require('../utils/videoWorkflow').installedVideoModels(nodes).some(model=>model.id==='wan22-comfy-i2v'));
 assert.ok(require('../utils/videoWorkflow').installedVideoModels(nodes).some(model=>model.id==='wan22-fast'),'Tiled fast profile remains available without native decoding');nodes.VAEDecode=decoder;
 nodes.LoraLoaderModelOnly.input.required.lora_name[0]=[];
 assert.equal(resolveAutomaticOptions(body,nodes).scene_video_model,'wan22-5b');
 assert.equal(chooseTheme('Watercolor city'), 'watercolor');assert.equal(chooseTheme('','Forests and mountains'),'nature');
});
