// Native ComfyUI video workflows. All outputs are silent; no audio latents or decoders.
function buildExtendedVideoWorkflow(settings,id,model){
 if(model.fast&&model.mode==='both'&&settings.referenceImage)model={...model,unet:model.image_unet,low_unet:model.image_low_unet,high_lora:model.image_high_lora,low_lora:model.image_low_lora};
 const node=(class_type,inputs)=>({class_type,inputs}),{width,height,frames,seed}=settings;
 const graph={
  '3':node('UNETLoader',{unet_name:model.unet,weight_dtype:'default'}),
  '4':node('CLIPLoader',{clip_name:'umt5_xxl_fp8_e4m3fn_scaled.safetensors',type:'wan',device:'default'}),
  '5':node('VAELoader',{vae_name:model.vae}),
  '6':node('CLIPTextEncode',{text:settings.prompt,clip:['4',0]}),
  '7':node('CLIPTextEncode',{text:settings.negative_prompt||'',clip:['4',0]}),
  '10':node('ModelSamplingSD3',{model:['3',0],shift:model.shift}),
  '12':node('EmptyHunyuanLatentVideo',{width,height,length:frames,batch_size:1}),
  '17':node('KSampler',{model:['10',0],positive:['6',0],negative:['7',0],latent_image:['12',0],seed,steps:model.steps,cfg:model.cfg,sampler_name:'euler',scheduler:'simple',denoise:1}),
  '18':node('VAEDecodeTiled',{samples:['17',0],vae:['5',0],tile_size:512,overlap:64,temporal_size:64,temporal_overlap:8}),
  '20':node('CreateVideo',{images:['18',0],fps:model.fps}),
  '19':node('SaveVideo',{video:['20',0],filename_prefix:`Photo-Studio/video-${id}`,format:'mp4','format.codec':'h264'})
 };
 if(settings.referenceImage)graph['1']=node('LoadImage',{image:settings.referenceImage});
 if(settings.endImage)graph['2']=node('LoadImage',{image:settings.endImage});
 let control;
 if(settings.controlVideo||model.requires_control_video){
  graph['30']=node('LoadVideo',{file:settings.controlVideo||'inventory.mp4'});
  graph['31']=node('GetVideoComponents',{video:['30',0]});
  graph['32']=node('ImageScale',{image:['31',0],upscale_method:'lanczos',width,height,crop:'disabled'});
  control=['32',0];
  if(settings.control_mode!=='prepared'){graph['33']=node('Canny',{image:control,low_threshold:0.1,high_threshold:0.6});control=['33',0];}
 }
 const conditioned=(type,extra={})=>node(type,{positive:['6',0],negative:['7',0],vae:['5',0],width,height,length:frames,batch_size:1,...extra});
 const routeConditioning=()=>{Object.assign(graph['17'].inputs,{positive:['12',0],negative:['12',1],latent_image:['12',2]});};

 if(model.engine==='wan22-dual'){
  if(model.decoder==='standard')graph['18']=node('VAEDecode',{samples:['17',0],vae:['5',0]});
  graph['13']=node('UNETLoader',{unet_name:model.low_unet,weight_dtype:'default'});
  graph['14']=node('ModelSamplingSD3',{model:['13',0],shift:model.shift});
  if(model.high_lora&&model.low_lora){
   graph['22']=node('LoraLoaderModelOnly',{model:['3',0],lora_name:model.high_lora,strength_model:1});
   graph['23']=node('LoraLoaderModelOnly',{model:['13',0],lora_name:model.low_lora,strength_model:1});
   graph['10'].inputs.model=['22',0];graph['14'].inputs.model=['23',0];
  }
  if(settings.referenceImage){graph['12']=node('WanImageToVideo',{positive:['6',0],negative:['7',0],vae:['5',0],width,height,length:frames,batch_size:1,start_image:['1',0]});}
  if(model.conditioning){
   const reference=model.conditioning==='Wan22FunControlToVideo'?{ref_image:['1',0]}:{start_image:['1',0]};
   graph['12']=conditioned(model.conditioning,{...reference,...(settings.endImage?{end_image:['2',0]}:{}),...(control?{control_video:control}:{})});
  }
  const positive=settings.referenceImage?['12',0]:['6',0],negative=settings.referenceImage?['12',1]:['7',0],latent=settings.referenceImage?['12',2]:['12',0],split=Math.floor(model.steps/2);
  graph['16']=node('KSamplerAdvanced',{model:['10',0],positive,negative,latent_image:latent,add_noise:'enable',noise_seed:seed,steps:model.steps,cfg:model.cfg,sampler_name:'euler',scheduler:'simple',start_at_step:0,end_at_step:split,return_with_leftover_noise:'enable'});
  graph['17']=node('KSamplerAdvanced',{model:['14',0],positive,negative,latent_image:['16',0],add_noise:'disable',noise_seed:seed,steps:model.steps,cfg:model.cfg,sampler_name:'euler',scheduler:'simple',start_at_step:split,end_at_step:model.steps,return_with_leftover_noise:'disable'});
 }else if(model.engine==='wan-control'){
  graph['12']=conditioned('Wan22FunControlToVideo',{ref_image:['1',0],control_video:control});routeConditioning();
  graph['17'].inputs.sampler_name='uni_pc';
  graph['18']=node('VAEDecode',{samples:['17',0],vae:['5',0]});
 }else if(model.engine==='wan-vace'){
  graph['22']=node('LoraLoaderModelOnly',{model:['3',0],lora_name:model.lora,strength_model:model.lora_strength});graph['10'].inputs.model=['22',0];
  graph['12']=conditioned('WanVaceToVideo',{strength:1,reference_image:['1',0],...(control?{control_video:control}:{})});routeConditioning();
  graph['17'].inputs.sampler_name='uni_pc';
  graph['26']=node('TrimVideoLatent',{samples:['17',0],trim_amount:['12',3]});
  graph['18']=node('VAEDecode',{samples:['26',0],vae:['5',0]});
 }else if(model.engine==='wan-fun-inpaint'){
  graph['8']=node('CLIPVisionLoader',{clip_name:'clip_vision_h.safetensors'});
  graph['9']=node('CLIPVisionEncode',{clip_vision:['8',0],image:['1',0],crop:'none'});
  graph['12']=conditioned('WanFunInpaintToVideo',{start_image:['1',0],clip_vision_output:['9',0],...(settings.endImage?{end_image:['2',0]}:{})});routeConditioning();
  graph['22']=node('SkipLayerGuidanceDiT',{model:['3',0],double_layers:'9,10',single_layers:'9,10',scale:3,start_percent:0.01,end_percent:0.8,rescaling_scale:0});graph['10'].inputs.model=['22',0];
  graph['23']=node('UNetTemporalAttentionMultiply',{model:['10',0],self_structural:1,self_temporal:1,cross_structural:1.2,cross_temporal:1.3});
  graph['24']=node('CFGZeroStar',{model:['23',0]});graph['17'].inputs.model=['24',0];graph['17'].inputs.sampler_name='uni_pc';
  graph['18']=node('VAEDecode',{samples:['17',0],vae:['5',0]});
 }else if(model.engine==='kandinsky5'){
  graph['4']=node('DualCLIPLoader',{clip_name1:'qwen_2.5_vl_7b_fp8_scaled.safetensors',clip_name2:'clip_l.safetensors',type:'kandinsky5',device:'default'});
  graph['6']=node('CLIPTextEncodeKandinsky5',{clip:['4',0],clip_l:settings.prompt,qwen25_7b:settings.prompt});
  graph['7']=node('CLIPTextEncodeKandinsky5',{clip:['4',0],clip_l:settings.negative_prompt||'',qwen25_7b:settings.negative_prompt||''});
  graph['12']=conditioned('Kandinsky5ImageToVideo',{start_image:['1',0]});routeConditioning();
  Object.assign(graph['17'].inputs,{sampler_name:'euler_ancestral',scheduler:'beta'});
  graph['26']=node('ReplaceVideoLatentFrames',{destination:['17',0],source:['12',3],index:0});
  graph['27']=node('NormalizeVideoLatentStart',{latent:['26',0],start_frame_count:4,reference_frame_count:5});
  graph['18']=node('VAEDecode',{samples:['27',0],vae:['5',0]});
 }else if(model.engine==='hunyuan15'){
  graph['3'].inputs.weight_dtype=model.weight_dtype||'default';
  graph['4']=node('DualCLIPLoader',{clip_name1:'qwen_2.5_vl_7b_fp8_scaled.safetensors',clip_name2:'byt5_small_glyphxl_fp16.safetensors',type:'hunyuan_video_15',device:'default'});
  graph['12']=node('EmptyHunyuanVideo15Latent',{width,height,length:frames,batch_size:1});
  if(settings.referenceImage){graph['8']=node('CLIPVisionLoader',{clip_name:'sigclip_vision_patch14_384.safetensors'});graph['9']=node('CLIPVisionEncode',{clip_vision:['8',0],image:['1',0],crop:'center'});graph['12']=node('HunyuanVideo15ImageToVideo',{positive:['6',0],negative:['7',0],vae:['5',0],width,height,length:frames,batch_size:1,start_image:['1',0],clip_vision_output:['9',0]});graph['17'].inputs.positive=['12',0];graph['17'].inputs.negative=['12',1];graph['17'].inputs.latent_image=['12',2];}
 }else if(model.engine==='ltx23'){
  graph['3']=node('CheckpointLoaderSimple',{ckpt_name:model.checkpoint});
  graph['4']=node('LTXAVTextEncoderLoader',{text_encoder:'gemma_3_12B_it_fp4_mixed.safetensors',ckpt_name:model.checkpoint,device:'default'});
  delete graph['5'];
  graph['21']=node('LTXVConditioning',{positive:['6',0],negative:['7',0],frame_rate:model.fps});
  graph['12']=node('EmptyLTXVLatentVideo',{width,height,length:frames,batch_size:1});
  if(settings.referenceImage)graph['12']=node('LTXVImgToVideo',{positive:['21',0],negative:['21',1],vae:['3',2],image:['1',0],width,height,length:frames,batch_size:1,strength:0.75});
  graph['10']=node('ModelSamplingLTXV',{model:['3',0],max_shift:2.05,base_shift:0.95,latent:settings.referenceImage?['12',2]:['12',0]});
  graph['17'].inputs={...graph['17'].inputs,positive:settings.referenceImage?['12',0]:['21',0],negative:settings.referenceImage?['12',1]:['21',1],latent_image:settings.referenceImage?['12',2]:['12',0],sampler_name:'euler',scheduler:'beta'};
  // Version 6 uses the dev first-pass schedule from ComfyUI's LTX-2.3
  // template (7a861fbd). Keep pre-existing jobs on their original graph.
  if(settings.workflow_version==null||settings.workflow_version>=6){
   const latent=settings.referenceImage?['12',2]:['12',0];
   if(settings.referenceImage)graph['12'].inputs.strength=1;
   delete graph['10'];
   graph['22']=node('LTXVScheduler',{steps:20,max_shift:2.05,base_shift:0.95,stretch:true,terminal:0.1,latent});
   graph['23']=node('CFGGuider',{model:['3',0],positive:graph['17'].inputs.positive,negative:graph['17'].inputs.negative,cfg:4});
   graph['24']=node('RandomNoise',{noise_seed:seed});
   graph['25']=node('KSamplerSelect',{sampler_name:'euler_ancestral'});
   graph['17']=node('SamplerCustomAdvanced',{noise:['24',0],guider:['23',0],sampler:['25',0],sigmas:['22',0],latent_image:latent});
  }
  graph['18'].inputs.vae=['3',2];
 }
 return graph;
}
module.exports={buildExtendedVideoWorkflow};
