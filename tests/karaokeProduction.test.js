const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),path=require('path'),os=require('os'),{promisify}=require('util'),exec=promisify(require('child_process').execFile);
const {productionSettings,productionRecipe,productionCacheKey,sceneRevision}=require('../utils/karaokeProduction');
const {karaokeSettings}=require('../utils/karaoke');
const {createKaraokeRenderer}=require('../services/karaokeRenderer');
test('production recipes isolate approval changes and reuse unchanged scene assets',()=>{
 const settings=karaokeSettings({fps:6,height:720,production_version:1,cues:[{start:1,end:3,text:'Fixture words'}]},20);
 assert.equal(productionRecipe(settings),productionRecipe({...settings,production_stage:'preview',preview_start:3,preview_job:'one'}));
 assert.notEqual(productionRecipe(settings),productionRecipe({...settings,title:'different'}));
 assert.equal(productionCacheKey(settings),productionCacheKey({...settings,scene_edits:[{index:0,description:'Changed image direction for this scene.',revision:1}]}));
 const scene={description:'Original image direction for this scene.'};assert.notEqual(sceneRevision(scene,0).asset_key,sceneRevision(scene,0,[{index:0,description:scene.description,revision:1}]).asset_key);
 assert.equal(sceneRevision(scene,1).asset_key,sceneRevision(scene,1,[{index:0,description:scene.description,revision:1}]).asset_key);
 assert.throws(()=>productionSettings({scene_edits:[{index:0,description:'too short',revision:0}]},3,20),/description/);
 assert.throws(()=>productionSettings({production_stage:'bad'},3,20),/stage/);
 assert.throws(()=>productionSettings({preview_start:20},3,20),/inside/);
});
test('storyboards publish images, samples stay silent, previews trim the continuous song clock, and uploaded video audio is excluded',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-production-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const source=path.join(dir,'source.wav'),clip=path.join(dir,'moving.mp4'),image=path.join(dir,'scene.jpg');
 await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','20','-y',source],{windowsHide:true});
 await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=s=320x180:r=6:d=2','-f','lavfi','-i','sine=frequency=1000:duration=2','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-y',clip],{windowsHide:true});
 await require('sharp')({create:{width:320,height:180,channels:3,background:'#645342'}}).jpeg().toFile(image);
 const caches=[],ai={prepare:async(settings,inputs,cache)=>{caches.push(cache);return {...settings,storyboard:[{index:0,start:0,end:20,description:'A consistent original test scene with movement.',revision:0,path:image}],scenes:[{index:0,start:0,end:20,path:settings.production_stage==='storyboard'?image:clip,...(settings.production_stage==='storyboard'?{}:{media:'video',motion:{playback_rate:1}})}]};}};
 const renderer=createKaraokeRenderer({ai});assert.ok((await renderer.probe(clip,{uploaded:true})).streams.some(stream=>stream.codec_type==='video'));const settings=karaokeSettings({production_version:1,video_style:'dynamic',scene_motion:'animated',word_timing:'line',height:720,fps:6,cover_enabled:false,cues:[{start:5,end:9,text:'Words at the original song time.'}]},20),inputs={source,backing:source};
 const dest=stage=>path.join(dir,'project','karaoke',stage,'attempt');
 const board=await renderer.render({...settings,production_stage:'storyboard'},inputs,dest('storyboard'));assert.equal(board.scene_0,'scene-0.jpg');assert.ok(!board.off);
 const sample=await renderer.render({...settings,production_stage:'sample'},inputs,dest('sample'));const sm=await renderer.probe(path.join(dest('sample'),sample.sample));assert.equal(sm.streams.filter(s=>s.codec_type==='audio').length,0);
 const preview=await renderer.render({...settings,production_stage:'preview',preview_start:3},inputs,dest('preview'));const pm=await renderer.probe(path.join(dest('preview'),preview.off));assert.ok(Math.abs(Number(pm.format.duration)-15)<.2);assert.match(await fs.readFile(path.join(dest('preview'),'lyrics.srt'),'utf8'),/00:00:05,000 --> 00:00:09,000/);
 assert.equal(new Set(caches).size,1,'All stages use the same scene cache');
 const upload=await renderer.render({...settings,production_stage:'preview',video_style:'uploaded',scene_motion:'still',preview_start:3}, {...inputs,video:clip},dest('uploaded'));
 const um=await renderer.probe(path.join(dest('uploaded'),upload.off));assert.equal(um.streams.filter(s=>s.codec_type==='audio').length,1);assert.ok(Math.abs(Number(um.format.duration)-15)<.2);
 // A loud tone in the uploaded footage must not enter the karaoke soundtrack.
 const decoded=await exec('ffmpeg',['-nostdin','-v','error','-i',path.join(dest('uploaded'),upload.off),'-vn','-f','s16le','-ac','1','pipe:1'],{encoding:'buffer',windowsHide:true,maxBuffer:4*1024*1024});assert.ok(decoded.stdout.every(byte=>byte===0));
});
