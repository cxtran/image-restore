const test=require('node:test'),assert=require('node:assert/strict'),{animationPlan}=require('../utils/karaokeVideoOptions'),{karaokeSettings}=require('../utils/karaoke');
test('movie frame rates generate more unique motion frames and model-specific smoothing',()=>{
 const base={cues:[{start:0,end:2,text:'Test words'}]};for(const fps of [6,12,16,24,30])assert.equal(karaokeSettings({...base,fps},3).fps,fps);
 assert.deepEqual([6,12,24,30].map(fps=>animationPlan({fps}).frames),[25,49,97,97]);assert.equal(animationPlan({fps:24}).playback_rate,1);assert.equal(animationPlan({fps:30}).interpolate,true);
 const photo=animationPlan({fps:24,scene_video_model:'wan21-photo'});assert.equal(photo.frames,65);assert.equal(photo.native_fps,16);assert.equal(photo.interpolate,true);
 const quality=animationPlan({fps:16,scene_video_model:'wan22-photo'});assert.equal(quality.width,1280);assert.equal(quality.height,720);assert.equal(quality.frames,65);assert.equal(quality.interpolate,false);const ltx=animationPlan({fps:24,scene_video_model:'ltx23'});assert.equal((ltx.frames-1)%8,0);
 assert.throws(()=>karaokeSettings({...base,scene_video_model:'wan21-small'},3),{status:422});
 const fast=animationPlan({fps:24,scene_video_model:'wan22-fast'});assert.equal(fast.frames,65);assert.equal(fast.width,832);assert.equal(fast.height,480);assert.equal(fast.native_fps,16);assert.equal(fast.playback_rate,1);assert.equal(fast.interpolate,false,'Fast exports repeat frames instead of expensive face-warping optical flow');
 assert.equal(karaokeSettings({...base,scene_video_model:'wan22-fast'},3).scene_video_model,'wan22-fast');
 const comfy=animationPlan({fps:24,scene_video_model:'wan22-comfy-i2v'});assert.equal(comfy.frames,81);assert.equal(comfy.width,704);assert.equal(comfy.height,400);assert.equal(comfy.native_fps,16);assert.equal(comfy.playback_rate,1);assert.equal(comfy.interpolate,false);
 assert.equal((animationPlan({fps:6,scene_video_model:'wan22-comfy-i2v'}).frames-1)%4,0);
});
