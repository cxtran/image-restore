const {videoModels}=require('./videoWorkflow');
const karaokeVideoModels=videoModels.filter(m=>!m.requires_control_video&&(m.mode==='image'||m.mode==='both'));
function animationPlan(settings){
 const model=karaokeVideoModels.find(m=>m.id===(settings.scene_video_model||'wan22-5b'));if(!model)throw new Error('Choose a compatible animation model.');
 const outputFps=Number(settings.fps)||12,effectiveFps=Math.min(outputFps,model.fps),frames=Math.ceil(effectiveFps*(model.karaoke_seconds||4)/4)*4+1,playbackRate=effectiveFps/model.fps;
 return {model:model.id,name:model.name,width:model.frame_sizes?.['16:9']?.[0]||(model.id==='wan22-5b'?1280:832),height:model.frame_sizes?.['16:9']?.[1]||(model.id==='wan22-5b'?704:480),frames,native_fps:model.fps,playback_rate:playbackRate,interpolate:outputFps>effectiveFps&&!model.fast,output_fps:outputFps};
}
const preparationEnd=settings=>settings.video_style==='dynamic'&&settings.scene_motion==='animated'?80:45;
module.exports={karaokeVideoModels,animationPlan,preparationEnd};
