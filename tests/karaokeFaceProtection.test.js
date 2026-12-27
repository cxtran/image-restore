const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs/promises'),os=require('os'),path=require('path'),{promisify}=require('util'),exec=promisify(require('child_process').execFile);
const {karaokeSettings}=require('../utils/karaoke'),{createKaraokeRenderer}=require('../services/karaokeRenderer');
test('animated mode rejects camera-only stills even when gentle character movement is enabled',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-no-still-fallback-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const audio=path.join(dir,'source.wav');await exec('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-t','2','-y',audio],{windowsHide:true});
 const settings=karaokeSettings({fps:24,height:720,scene_motion:'animated',word_timing:'line',protect_faces:true,cues:[{start:0,end:2,text:'Moving character test'}]},2),renderer=createKaraokeRenderer({ai:{prepare:async s=>({...s,scenes:[{start:0,end:2,path:'still.jpg',media:'camera'}]})}});
 await assert.rejects(renderer.render(settings,{source:audio,backing:audio},path.join(dir,'export')),/requires moving AI clips/);
});
