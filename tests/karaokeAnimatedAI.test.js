const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path'),sharp=require('sharp');
const {createKaraokeAI,parseSongContext}=require('../services/karaokeAI'),{buildVideoWorkflow}=require('../utils/videoWorkflow');
test('whole-song brief is required and all animated scenes use native silent video conditioning before low-fps rendering',async t=>{
 assert.throws(()=>parseSongContext('{"summary":"only"}'),/missing/);
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-animate-ai-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const info={};for(const model of ['wan22-5b','wan21-photo'])for(const node of Object.values(buildVideoWorkflow({model,referenceImage:'scene.jpg',prompt:'test',width:832,height:480,frames:25,seed:1},'inventory'))){info[node.class_type]||={input:{required:{}}};for(const key of ['unet_name','clip_name','vae_name'])if(key in node.inputs){info[node.class_type].input.required[key]||=[[]];info[node.class_type].input.required[key][0].push(node.inputs[key]);}}
 const brief={summary:'A complete story about memory and reunion.',narrative_arc:'Separation gives way to a hopeful reunion at the ending.',setting:'A rainy Vietnamese city.',character_continuity:'The same couple remains recognizable.',visual_motifs:['rain','old streets']},histories={},polls={},posted=[],updates=[],image=await sharp({create:{width:64,height:36,channels:3,background:'#776655'}}).jpeg().toBuffer();
 const client={get:async(url,options)=>{if(url==='/object_info')return {data:info};if(url==='/queue')return {data:{queue_running:Object.keys(histories).map(id=>[0,id]),queue_pending:[]}};if(url.startsWith('/history/')){const id=url.split('/').at(-1);return {data:histories[id]&&(polls[id]=(polls[id]||0)+1)>1?{[id]:histories[id]}:{}};}if(url==='/view')return {data:options.params.filename.endsWith('.mp4')?Buffer.alloc(2048):image};throw Error(url);},post:async(url,body)=>{if(url==='/upload/image')return {data:{name:'start-frame.jpg'}};if(url!=='/prompt')throw Error(url);posted.push(body.prompt);const graph=body.prompt;let output;if(graph['2']?.class_type==='TextGenerate'){const input=JSON.parse(graph['2'].inputs.prompt);output={'3':{text:[JSON.stringify(input.full_song_lyrics?brief:{scenes:input.sections.map(()=>({description:'A quiet rainy city scene with the same couple and a hopeful sense of reunion.'}))})]}};}else output={'19':graph['19'].class_type==='SaveVideo'?{videos:[{filename:'scene.mp4',type:'output'}]}:{images:[{filename:'scene.jpg',type:'output'}]}};histories[body.prompt_id]={status:{completed:true},outputs:output};return {data:{prompt_id:body.prompt_id}};}};
 const settings={title:'Test',language:'vi',scene_count:3,scene_model:'klein',protect_faces:false,scene_motion:'animated',video_style:'dynamic',word_timing:'line',fps:6,width:1280,height:720,seconds:12,cues:[{start:0,end:4,text:'Opening lyric'},{start:4,end:8,text:'Middle lyric'},{start:8,end:12,text:'Ending lyric'}]},ai=createKaraokeAI({client,wait:async()=>{},trackProgress:()=>({ready:Promise.resolve(),state:()=>({progress:50}),close(){}})}),result=await ai.prepare(settings,{},dir,(value,detail)=>updates.push({value,detail}));
 assert.equal(JSON.parse(posted[0]['2'].inputs.prompt).full_song_lyrics,'Opening lyric\nMiddle lyric\nEnding lyric');assert.equal(posted[1]['2'].inputs.system_prompt.includes('whole-song visual brief'),true);assert.deepEqual(result.song_context,brief);assert.equal(result.scenes.length,3);assert.ok(result.scenes.every(s=>s.media==='video'&&s.motion.playback_rate===.25));
 const videos=posted.filter(p=>p['19']?.class_type==='SaveVideo');assert.equal(videos.length,3);assert.ok(videos.every(p=>p['12'].inputs.length===25&&p['20'].inputs.fps===24&&p['1'].class_type==='LoadImage'));assert.ok(videos.every(p=>!Object.values(p).some(n=>/Audio|Music/.test(n.class_type))));assert.equal(result.fps,6);
 assert.ok(updates.some(u=>u.detail?.phase==='animation'&&u.detail.stage_percent===50&&u.value<80));
 const protectedStart=posted.length;const protectedScenes=await ai.prepare({...settings,protect_faces:true},{},path.join(dir,'face-safe'));assert.ok(protectedScenes.scenes.every(s=>s.media==='video'&&s.motion.gentle_character_motion));assert.equal(posted.slice(protectedStart).filter(p=>p['19']?.class_type==='SaveVideo').length,3);assert.ok(posted.slice(protectedStart).filter(p=>p['19']?.class_type==='SaveVideo').every(p=>p['6'].inputs.text.includes('person visibly shifts their stance')));
 const count=posted.length;await ai.prepare(settings,{},dir);assert.equal(posted.length,count);
 await ai.prepare({...settings,fps:24,scene_video_model:'wan21-photo'},{},path.join(dir,'wan21'));const other=posted.slice(count).filter(p=>p['19']?.class_type==='SaveVideo');assert.equal(other.length,3);assert.ok(other.every(p=>p['20'].inputs.fps===16&&p['12'].inputs.length===65&&p['8'].class_type==='CLIPVisionLoader'));

 const stagesDir=path.join(dir,'preview-first'),stageStart=posted.length;
 const storyboard=await ai.prepare({...settings,production_stage:'storyboard'},{},stagesDir);
 assert.ok(storyboard.scenes.every(scene=>!scene.media),'Storyboard images must not silently animate');
 assert.equal(posted.slice(stageStart).filter(graph=>graph['19']?.class_type==='SaveVideo').length,0);
 const sampleStart=posted.length;
 const sampleUpdates=[];await ai.prepare({...settings,production_stage:'sample',sample_scene:1},{},stagesDir,(value,detail)=>sampleUpdates.push({value,detail}));
 assert.equal(posted.slice(sampleStart).filter(graph=>graph['19']?.class_type==='SaveVideo').length,1,'Only the selected scene is animated for the sample');
 assert.ok(sampleUpdates.some(update=>update.detail.phase==='animation'&&update.value>50),'A single-scene sample uses the whole preparation range, not one storyboard slot');
 assert.equal(sampleUpdates.at(-1).value,80,'The selected sample reaches the end of preparation even when it is not the last scene');
 const fullStart=posted.length;
 await ai.prepare({...settings,production_stage:'export'},{},stagesDir);
 assert.equal(posted.slice(fullStart).filter(graph=>graph['19']?.class_type==='SaveVideo').length,2,'The approved sample is reused during the full render');
 const replaceStart=posted.length,edits=[{index:2,description:'One revised scene with the same character in a warm rainy city street.',revision:1}];
 const replaced=await ai.prepare({...settings,production_stage:'storyboard',scene_edits:edits},{},stagesDir);
 assert.equal(posted.slice(replaceStart).filter(graph=>graph['19']?.class_type==='SaveImage').length,1,'Replacing one scene leaves the other thumbnails intact');
 assert.equal(replaced.storyboard[0].file,storyboard.storyboard[0].file);
 assert.notEqual(replaced.storyboard[2].file,storyboard.storyboard[2].file);

 const retiredFile=path.join(stagesDir,'song-context-v1.task.json'),retired=JSON.parse(await fs.readFile(retiredFile,'utf8')),oldId=retired.id;delete retired.result;retired.cancelled=true;await fs.writeFile(retiredFile,JSON.stringify(retired));await fs.unlink(path.join(stagesDir,'song-context-v1.json'));const retryStart=posted.length;
 await ai.prepare({...settings,production_stage:'storyboard',scene_edits:edits},{},stagesDir);assert.notEqual(JSON.parse(await fs.readFile(retiredFile,'utf8')).id,oldId);assert.equal(posted.length-retryStart,1,'Cancelled prompt IDs are replaced while completed scene assets remain reusable');

});
