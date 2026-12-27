const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path'),sharp=require('sharp');
const {createKaraokeAI,validateAlignment,parseStoryboard,sceneGroups}=require('../services/karaokeAI');
const {resolveCasting}=require('../utils/karaokeCasting');
test('scene styles and custom direction are validated and scenery-only casting avoids beauty instructions',()=>{
  const {resolveSceneStyle,styles}=require('../utils/karaokeSceneStyle'),{karaokeSettings}=require('../utils/karaoke'),base={cues:[{start:0,end:2,text:'Test'}]};
  for(const style of styles)assert.equal(karaokeSettings({...base,scene_style:style.id},2).scene_style,style.id);
  assert.equal(karaokeSettings(base,2).scene_style,'cinematic');assert.equal(karaokeSettings({...base,scene_direction:'  Elegant outfits.  '},2).scene_direction,'Elegant outfits.');
  for(const value of [null,{},'unsupported'])assert.throws(()=>karaokeSettings({...base,scene_style:value},2),{status:422});
  for(const value of [null,{},'x'.repeat(801)])assert.throws(()=>karaokeSettings({...base,scene_direction:value},2),{status:422});
  const scenery=resolveSceneStyle({scene_style:'watercolor'},false);assert.ok(!scenery.guidance.includes('photogenic adults'));assert.match(scenery.guidance,/No people selected/);
});
test('casting Auto follows specific lyric languages, supports explicit overrides and scenery-only scenes',()=>{
  assert.equal(resolveCasting('auto','vi').resolved,'vietnamese');assert.equal(resolveCasting('auto','ja').resolved,'japanese');
  assert.equal(resolveCasting('auto','en').resolved,'diverse');assert.equal(resolveCasting('auto','es').resolved,'diverse');
  assert.equal(resolveCasting('japanese','vi').resolved,'japanese');assert.match(resolveCasting('none','vi').guidance,/Do not include any people/);
  assert.throws(()=>resolveCasting('unsupported','vi'));
  const {karaokeSettings}=require('../utils/karaoke');assert.equal(karaokeSettings({cues:[{start:0,end:2,text:'Test'}]},2).character_background,'auto');
  for(const choice of [null,{},'unsupported'])assert.throws(()=>karaokeSettings({character_background:choice,cues:[{start:0,end:2,text:'Test'}]},2),{status:422});
});
const cues=[{start:0,end:2,text:'Một câu.'},{start:2,end:4,text:'Tiếng Việt.'}];
const aligned={method:'whisper-medium-forced-alignment',cues:cues.map((cue,i)=>({...cue,start:i*2+.3,end:i*2+1.8,words:cue.text.split(' ').map((text,j)=>({text,start:i*2+.3+j*.8,end:i*2+.8+j,probability:.9,aligned:true}))}))};
test('alignment preserves supplied words and real gaps, rejects drift/rewrites, and leaves uncertain words unhighlighted',()=>{
  const result=validateAlignment(aligned,cues,4);assert.equal(result.cues[0].words[0].start,.3);assert.equal(result.cues[1].start,2.3);
  const wrong=structuredClone(aligned);wrong.cues[0].words[0].text='Invented';assert.throws(()=>validateAlignment(wrong,cues,4));
  const overlap=structuredClone(aligned);overlap.cues[1].words[0].start=0;assert.throws(()=>validateAlignment(overlap,cues,4));
  const uncertain=structuredClone(aligned);uncertain.cues[0].words[0].probability=.01;assert.equal(validateAlignment(uncertain,cues,4).cues[0].words[0].aligned,false);
  assert.throws(()=>validateAlignment({...aligned,method:'estimated'},cues,4));
});
test('storyboard groups cover the full recording and require one valid visual prompt per section',()=>{
  const groups=sceneGroups(cues,4,3);assert.equal(groups[0].start,0);assert.equal(groups.at(-1).end,4);assert.equal(groups[1].start,groups[0].end);
  assert.equal(parseStoryboard('```json\n{"scenes":[{"description":"A quiet rain-soaked street at night."}]}\n```',1).length,1);
  assert.throws(()=>parseStoryboard('{"scenes":[]}',3));assert.throws(()=>parseStoryboard('not json',3));
  assert.equal(parseStoryboard('{"scenes":[{"description":"A complete rainy street description."}]',1).length,1);
  assert.throws(()=>parseStoryboard('{"scenes":[{"description":"An unfinished',1));
});
test('an uncertain alignment submission is polled by its saved ID and never silently resubmitted or estimated',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-uncertain-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));let clock=1000,posts=0;
  await fs.writeFile(path.join(directory,'alignment-v9.task.json'),JSON.stringify({id:'saved-request',submitted_at:1}));
  const ai=createKaraokeAI({now:()=>clock,wait:async()=>{clock+=61000;},client:{get:async url=>({data:url.startsWith('/object_info')?{PhotoStudioAlignLyrics:{}}:url==='/queue'?{queue_running:[],queue_pending:[]}:{}}),post:async()=>{posts++;throw Error('Must not submit');}}});
  await assert.rejects(ai.prepare({cues,seconds:4,word_timing:'aligned',language:'vi',video_style:'plain'},{source:'not-read'},directory),/not resubmitted/);assert.equal(posts,0);
});
test('AI preparation uses recorded audio, durable IDs and the app image workflow, then reuses completed work',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-ai-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));const audio=path.join(directory,'vocals.mp3');await fs.writeFile(audio,'provided recording');
  const histories={},posted=[],bytes=await sharp({create:{width:64,height:36,channels:3,background:'#35234b'}}).png().toBuffer();
  const client={get:async(url)=>{if(url.startsWith('/object_info'))return {data:{PhotoStudioAlignLyrics:{}}};if(url.startsWith('/history/')){const id=url.split('/').at(-1);return {data:histories[id]?{[id]:histories[id]}:{}};}if(url==='/queue')return {data:{queue_running:[],queue_pending:[]}};if(url==='/view')return {data:bytes};throw Error(url);},post:async(url,body)=>{if(url==='/upload/image')return {data:{name:'provided-vocals.mp3'}};if(url==='/prompt'){posted.push(body);const alignment=body.prompt['2']?.class_type==='PhotoStudioAlignLyrics',story=body.prompt['2']?.class_type==='TextGenerate';histories[body.prompt_id]={status:{completed:true},outputs:alignment?{'3':{text:[JSON.stringify(aligned)]}}:story?{'3':{text:[JSON.stringify(body.prompt['2'].inputs.prompt.includes('full_song_lyrics')?{summary:'A story of separation and fond memories.',narrative_arc:'The characters remember their past and find acceptance.',setting:'Rainy streets in a familiar city.',character_continuity:'The same adults recur throughout the story.',visual_motifs:['rain','warm windows']}:{scenes:Array.from({length:1},(_,i)=>({description:'An original quiet rainy city scene number '+i}))})]}}:{'19':{images:[{filename:'scene.png',type:'output'}]}}};return {data:{prompt_id:body.prompt_id}};}throw Error(url);}};
  const ai=createKaraokeAI({client,wait:async()=>{}}),settings={cover_enabled:true,cues:cues.map(c=>({...c,start:c.start+.2,end:c.end+.2})),seconds:4.2,offset:.2,word_timing:'aligned',language:'vi',video_style:'dynamic',character_background:'japanese',scene_style:'oil-painting',scene_direction:'Elegant coordinated outfits and warm lighting.',scene_count:3,scene_model:'klein',width:1280,height:720,title:'Test'};
  const prepared=await ai.prepare(settings,{source:audio,vocals:audio},directory);assert.equal(prepared.scenes.length,3);assert.ok(prepared.cover.path.endsWith('cover-background-v2.jpg'));assert.equal(prepared.cues[0].start,.5);assert.equal(JSON.parse(posted[0].prompt['2'].inputs.cues_json)[0].start,0);assert.equal(posted.length,10);assert.equal(posted[0].prompt['2'].inputs.language,'vi');assert.equal(JSON.parse(posted[0].prompt['2'].inputs.cues_json)[0].text,'Một câu.');
  assert.equal(JSON.parse(posted[1].prompt['2'].inputs.prompt).full_song_lyrics,settings.cues.map(c=>c.text).join('\n'));assert.ok(posted.filter(t=>t.prompt['2']?.class_type==='TextGenerate'&&!t.prompt['2'].inputs.prompt.includes('full_song_lyrics')).every(t=>JSON.parse(t.prompt['2'].inputs.prompt).whole_song_context.summary==='A story of separation and fond memories.'));
  const images=posted.filter(task=>task.prompt['19']);assert.equal(images.length,4);assert.equal(posted.filter(task=>task.prompt['2']?.class_type==='TextGenerate').length,5,'Incomplete bulk storyboard should be rebuilt section by section.');assert.ok(images.every(task=>task.prompt['19'].class_type==='SaveImage'));assert.ok(images.every(task=>!Object.values(task.prompt).some(n=>/Audio|Music/.test(n.class_type))));
  assert.match(posted[1].prompt['2'].inputs.system_prompt,/cast Japanese characters/);assert.equal(JSON.parse(posted[2].prompt['2'].inputs.prompt).character_background,'Japanese');
  assert.ok(images.every(task=>task.prompt['6'].inputs.text.includes('cast Japanese characters')));assert.equal(prepared.scenes[0].casting.resolved,'japanese');assert.ok(images.every(task=>task.prompt['6'].inputs.text.includes('Extend the picture edge to edge')));assert.ok(!posted[1].prompt['2'].inputs.system_prompt.includes('bottom third dark'));assert.match(posted[1].prompt['2'].inputs.system_prompt,/Original oil paintings/);assert.equal(prepared.scenes[0].style.id,'oil-painting');for(const task of images){assert.match(task.prompt['6'].inputs.text,/Original oil paintings/);assert.match(task.prompt['6'].inputs.text,/photogenic adults/);assert.match(task.prompt['6'].inputs.text,/Elegant coordinated outfits and warm lighting/);assert.ok(!task.prompt['6'].inputs.text.includes('Cinematic widescreen 16:9 photograph'));}
  await ai.prepare(settings,{source:audio,vocals:audio},directory);assert.equal(posted.length,10);assert.equal((await sharp(prepared.scenes[0].path).metadata()).width,1280);
  const reference=path.join(directory,'person.jpg');await fs.writeFile(reference,bytes);const before=posted.length;
  const referenced=await ai.prepare({...settings,word_timing:'line',reference_character:true},{source:audio,reference},path.join(directory,'reference'));
  const referenceTasks=posted.slice(before).filter(task=>task.prompt['19']);assert.equal(referenceTasks.length,4);
  assert.ok(referenceTasks.every(task=>task.prompt['1']?.class_type==='LoadImage'));
  assert.ok(referenceTasks.every(task=>task.prompt['6'].inputs.text.includes('Preserve their facial identity')));
  assert.equal(referenced.scenes[0].casting.resolved,'reference');

});

test('an unaligned tail remains line-only for review instead of aborting the export',()=>{
 const input=[...cues,{start:5,end:7,text:'Review.'}],result=structuredClone(aligned);
 result.cues.push({start:5,end:7,text:'Review.',word_timing:'supplied-line-timing',words:[{text:'Review.',start:5,end:5,probability:.001,aligned:false}]});
 const prepared=validateAlignment(result,input,8);assert.equal(prepared.cues[2].end,7);assert.equal(prepared.review_lines[0].line,3);assert.equal(prepared.cues[2].words[0].aligned,false);
 result.cues[2].words[0].aligned=true;assert.throws(()=>validateAlignment(result,input,8),/review data/);
});

test('uncertain words never disable the remaining reliable word highlights',()=>{
 const uncertain=structuredClone(aligned);let index=0;for(const cue of uncertain.cues)for(const word of cue.words)if(index++<3)word.probability=0;
 const result=validateAlignment(uncertain,cues,4);assert.equal(result.method,'whisper-medium-forced-alignment');assert.equal(result.cues.flatMap(c=>c.words).filter(w=>w.aligned).length,1);assert.equal(result.review_words,3);assert.equal(result.cues[1].words[1].start,uncertain.cues[1].words[1].start);
});
