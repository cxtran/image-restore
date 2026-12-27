const test=require('node:test'),assert=require('node:assert/strict'),{animationPlan}=require('../utils/karaokeVideoOptions'),{karaokeSettings}=require('../utils/karaoke');
test('movie frame rates generate more unique motion frames and model-specific smoothing',()=>{
 const base={cues:[{start:0,end:2,text:'Test words'}]};for(const fps of [6,12,24,30])assert.equal(karaokeSettings({...base,fps},3).fps,fps);
 assert.deepEqual([6,12,24,30].map(fps=>animationPlan({fps}).frames),[25,49,97,97]);assert.equal(animationPlan({fps:24}).playback_rate,1);assert.equal(animationPlan({fps:30}).interpolate,true);
 const photo=animationPlan({fps:24,scene_video_model:'wan21-photo'});assert.equal(photo.frames,65);assert.equal(photo.native_fps,16);assert.equal(photo.interpolate,true);
 assert.throws(()=>karaokeSettings({...base,scene_video_model:'wan21-small'},3),{status:422});
});
