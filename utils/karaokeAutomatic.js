const {installedVideoModels}=require('./videoWorkflow');
const {buildGenerationWorkflow}=require('./generationWorkflow');
const fail=message=>Object.assign(new Error(message),{status:422});
function chooseTheme(direction='',context=''){
 const text=(direction+' '+context).toLowerCase();
 return /watercolor|màu nước/.test(text)?'watercolor':/painting|sơn dầu|tranh vẽ/.test(text)?'oil-painting':/forest|mountain|ocean|thiên nhiên|biển|rừng/.test(text)?'nature':/music video|neon|dance|nhảy/.test(text)?'music-video':'cinematic';
}
function availableSceneModels(nodes){
  return ['klein','z-image','sdxl'].filter(model=>Object.values(buildGenerationWorkflow({model,prompt:'Inventory',width:1280,height:720,seed:1},'check')).every(node=>{
    if(!nodes[node.class_type])return false;
    return ['unet_name','ckpt_name','clip_name','clip_name1','clip_name2','vae_name','lora_name'].every(field=>{
      if(!(field in node.inputs))return true;
      const def=nodes[node.class_type].input?.required?.[field];
      return (Array.isArray(def?.[0])?def[0]:def?.[1]?.options||[]).includes(node.inputs[field]);
    });
  }));
}
function resolveAutomaticOptions(body,nodes,context=''){
  const result={...body},resolved={};
  if(!body.scene_style||body.scene_style==='auto'){
    result.scene_style=chooseTheme(body.scene_direction,context);
    // Style IDs are shared with the existing renderer; never invent a theme.
    if(!require('./karaokeSceneStyle').styles.some(style=>style.id===result.scene_style))result.scene_style='cinematic';
    resolved.theme=result.scene_style;
  }
  const scenes=availableSceneModels(nodes);
  if(!body.scene_model||body.scene_model==='auto'){
    result.scene_model=body.reference_character?'klein':scenes[0];
    if((!result.scene_model||!scenes.includes(result.scene_model))&&body.video_style==='dynamic')throw fail('No compatible scene image model is installed. Choose Simple background or install a scene model.');
    result.scene_model||='klein';
    resolved.scene_model=result.scene_model;
  }else if(!scenes.includes(body.scene_model)&&body.video_style==='dynamic')throw fail('The selected scene image model is not installed. Choose Auto or another installed model.');
  const available=installedVideoModels(nodes).filter(model=>!model.requires_control_video&&(model.mode==='image'||model.mode==='both'));
  if(!body.scene_video_model||body.scene_video_model==='auto'){
    result.scene_video_model=['wan22-comfy-i2v','wan22-fast','wan22-5b','wan21-photo'].find(id=>available.some(model=>model.id===id));
    if(!result.scene_video_model&&body.scene_motion==='animated'&&body.video_style==='dynamic')throw fail('No recommended animation model is installed. Choose Simple background or install Wan2.2 Fast.');
    result.scene_video_model||='wan22-fast';resolved.video_model=result.scene_video_model;
  }else if(body.video_style==='dynamic'&&body.scene_motion==='animated'&&!available.some(model=>model.id===body.scene_video_model))throw fail('The selected animation model is not installed. Choose Auto or an installed model.');
  return {...result,automatic_selection:resolved};
}
module.exports={availableSceneModels,resolveAutomaticOptions,chooseTheme};
