const {buildExtendedVideoWorkflow}=require('./extendedVideoWorkflow');
const wan22Fast={mode:'both',engine:'wan22-dual',fast:true,max_segment_seconds:6,unet:'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors',low_unet:'wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors',image_unet:'wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors',image_low_unet:'wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors',high_lora:'wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors',low_lora:'wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors',image_high_lora:'wan2.2_i2v_lightx2v_4steps_lora_v1_high_noise.safetensors',image_low_lora:'wan2.2_i2v_lightx2v_4steps_lora_v1_low_noise.safetensors',vae:'wan_2.1_vae.safetensors',fps:16,steps:4,cfg:1,shift:5};
const videoModels = [
  {...wan22Fast,id:'wan22-fast',name:'Wan 2.2 · 14B Fast · 480p · recommended',recommended:true,description:'LightX2V acceleration: four steps with matching high/low-noise LoRAs. Text or image to video at 832×480. Recommended for samples and efficient scene generation. Native 16 fps; higher-fps karaoke exports repeat frames to preserve faces and avoid slow optical-flow processing.',frame_sizes:{'16:9':[832,480],'9:16':[480,832],'1:1':[640,640]}},
  {...wan22Fast,id:'wan22-fast-hd',name:'Wan 2.2 · 14B Fast · 720p',description:'The same four-step LightX2V workflow at 1280×720 for more detail. Higher resolution takes longer and uses more memory. Native 16 fps; higher-fps karaoke exports repeat frames.',frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {...wan22Fast,id:'wan22-comfy-i2v',name:'Wan 2.2 · ComfyUI 5s Fast I2V',mode:'image',max_segment_seconds:5,karaoke_seconds:5,decoder:'standard',unet:wan22Fast.image_unet,low_unet:wan22Fast.image_low_unet,high_lora:wan22Fast.image_high_lora,low_lora:wan22Fast.image_low_lora,description:'TV adaptation of the AI server’s video_wan2_2_14B_i2v fast branch: matching I2V LightX2V LoRAs, four steps, CFG 1, shift 5 and native VAE decoding. Five-second karaoke shots at 704×400 and 16 fps; the final video fills 16:9. Higher output frame rates repeat frames. Lower generated resolution than the 480p/720p presets.',frame_sizes:{'16:9':[704,400],'9:16':[400,704],'1:1':[640,640]}},
  { id: 'wan21-small', name: 'Wan 2.1 · 1.3B', mode: 'text', description: 'Lightweight text-to-video. A good starting point.', unet: 'Wan2_1-T2V-1_3B_bf16.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 30, cfg: 6, shift: 8 },
  { id: 'wan22-5b', name: 'Wan 2.2 · 5B', mode: 'both', description: 'Create a video from text or animate a reference photo.', unet: 'wan2.2_ti2v_5B_fp16.safetensors', vae: 'wan2.2_vae.safetensors', fps: 24, steps: 20, cfg: 5, shift: 8 },
  { id: 'wan21-large', name: 'Wan 2.1 · 14B', mode: 'text', description: 'Larger text-to-video model. More memory and processing time.', unet: 'Wan2_1-T2V-14B_fp8_e4m3fn.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 20, cfg: 6, shift: 8 },
  { id: 'wan21-photo', name: 'Wan 2.1 · 14B Photo to video', mode: 'image', description: 'Animate a reference photo. A starting photo is required.', unet: 'Wan2_1-I2V-14B-480P_fp8_e5m2.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 20, cfg: 6, shift: 8 },
  {id:'wan22-photo',name:'Wan 2.2 · 14B · Image to video',mode:'image',engine:'wan22-dual',description:'Quality candidate for character animation. High/low-noise experts; slower on 16 GB GPUs. Native 16 fps.',unet:'wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors',low_unet:'wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors',vae:'wan_2.1_vae.safetensors',fps:16,steps:20,cfg:3.5,shift:5,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'wan22-large',name:'Wan 2.2 · 14B · Text to video',mode:'text',engine:'wan22-dual',continuation:'wan22-photo',description:'Text-to-video with high/low-noise experts. Larger and slower; native 16 fps.',unet:'wan2.2_t2v_high_noise_14B_fp8_scaled.safetensors',low_unet:'wan2.2_t2v_low_noise_14B_fp8_scaled.safetensors',vae:'wan_2.1_vae.safetensors',fps:16,steps:20,cfg:3.5,shift:5,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'wan21-photo-hd',name:'Wan 2.1 · 14B · 720p Image to video',mode:'image',description:'720p reference-image animation. Slower quality preset; native 16 fps.',unet:'Wan2_1-I2V-14B-720P_fp8_e4m3fn.safetensors',vae:'wan_2.1_vae.safetensors',fps:16,steps:40,cfg:6,shift:5,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  ...require('./videoModelAdditions').addedVideoModels(wan22Fast),
  {id:'hunyuan15-photo-fp8',name:'HunyuanVideo 1.5 · 720p Image to video · FP8 memory saver · experimental',mode:'image',engine:'hunyuan15',retired:true,weight_dtype:'fp8_e4m3fn',experimental:true,description:'Casts the installed model to FP8 to reduce weight memory. Intended to reduce offloading on 16 GB GPUs; speed and quality are not yet benchmarked. Still heavy: start with 2 seconds. Quantization may affect quality. Wan 2.2 Fast is the faster starting option. Native 24 fps.',unet:'hunyuanvideo1.5_720p_i2v_fp16.safetensors',vae:'hunyuanvideo15_vae_fp16.safetensors',fps:24,steps:20,cfg:6,shift:7,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'hunyuan15-text-fp8',name:'HunyuanVideo 1.5 · 720p Text to video · FP8 memory saver · experimental',mode:'text',engine:'hunyuan15',retired:true,continuation:'hunyuan15-photo-fp8',weight_dtype:'fp8_e4m3fn',experimental:true,description:'Casts the installed model to FP8 to reduce weight memory. Intended to reduce offloading on 16 GB GPUs; speed and quality are not yet benchmarked. Still heavy: start with 2 seconds. Quantization may affect quality. Wan 2.2 Fast is the faster starting option. Native 24 fps.',unet:'hunyuanvideo1.5_720p_t2v_fp16.safetensors',vae:'hunyuanvideo15_vae_fp16.safetensors',fps:24,steps:20,cfg:6,shift:7,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'hunyuan15-photo',name:'HunyuanVideo 1.5 · 720p Image to video · FP16 slow · experimental',mode:'image',engine:'hunyuan15',retired:true,experimental:true,description:'Heavy FP16 animation model. A short clip can take tens of minutes on a 16 GB GPU. Consider the smaller Wan 2.2 5B model for an initial sample. Native 24 fps.',unet:'hunyuanvideo1.5_720p_i2v_fp16.safetensors',vae:'hunyuanvideo15_vae_fp16.safetensors',fps:24,steps:20,cfg:6,shift:7,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'hunyuan15-text',name:'HunyuanVideo 1.5 · 720p Text to video · FP16 slow · experimental',mode:'text',engine:'hunyuan15',retired:true,continuation:'hunyuan15-photo',experimental:true,description:'Alternative text-to-video workflow. Memory intensive; native 24 fps.',unet:'hunyuanvideo1.5_720p_t2v_fp16.safetensors',vae:'hunyuanvideo15_vae_fp16.safetensors',fps:24,steps:20,cfg:6,shift:7,frame_sizes:{'16:9':[1280,720],'9:16':[720,1280],'1:1':[960,960]}},
  {id:'ltx23',name:'LTX-2.3 · 22B · video only · experimental',mode:'both',engine:'ltx23',retired:true,checkpoint:'ltx-2.3-22b-dev.safetensors',experimental:true,frame_multiple:8,spatial_multiple:32,description:'Experimental human anatomy and identity: distortions can still occur. Uses the LTX dev schedule and full reference-image conditioning. Start with a 2-second reference-photo sample and subtle motion; use Wan 2.2 Fast for a faster alternative. Large 22B checkpoint; native 24 fps.',fps:24,steps:30,cfg:3,frame_sizes:{'16:9':[1280,704],'9:16':[704,1280],'1:1':[960,960]}}
];
const encoder = 'umt5_xxl_fp8_e4m3fn_scaled.safetensors';
const sizes = { '16:9': [832, 480], '9:16': [480, 832], '1:1': [640, 640] };
const wan22Sizes = { '16:9': [1280, 704], '9:16': [704, 1280], '1:1': [960, 960] };
const workflowVersion = 7;
const videoDurations = [2, 3, 5, 6, 8, 10, 15, 20, 30, 60];
const transitionFrames = 4;

function videoOutputDimensions(ratio, width, height) {
  if (ratio === '16:9') return [width, Math.round(width * 9 / 16 / 2) * 2];
  if (ratio === '9:16') return [Math.round(height * 9 / 16 / 2) * 2, height];
  return [width, height];
}

function planVideoSegments(modelId, seconds) {
  const model = videoModels.find(item => item.id === modelId);
  if (!model || !videoDurations.includes(seconds) || (model.single_segment&&seconds>(model.max_segment_seconds||5))) throw new Error('Unsupported video duration or model');
  const targetFrames = seconds * model.fps, maxFrames = (model.max_segment_seconds||5) * model.fps + 1;
  let count = 1;
  // Continuations restart one frame before the outgoing overlap begins. Drop
  // their repeated reference frame so incoming frame 1 aligns with that overlap.
  // Budget extra frames to retain the exact requested length after blending.
  while (count * maxFrames - (count - 1) * (transitionFrames + 1) < targetFrames) count++;
  const rawTarget = targetFrames + (count - 1) * (transitionFrames + 1);
  const multiple=model.frame_multiple||4,frames = Math.min(maxFrames, Math.max(17, Math.ceil((rawTarget / count - 1) / multiple) * multiple + 1));
  const continuation = model.mode === 'text' ? model.continuation||'wan21-photo' : model.id;
  return { targetFrames, transitionFrames: count > 1 ? transitionFrames : 0,
    segments: Array.from({ length: count }, (_, index) => ({ index, model: index ? continuation : model.id, frames, state: 'pending' })) };
}

function videoDimensions(ratio, source, model = 'wan21-small') {
  const definition=videoModels.find(item=>item.id===model),presets = definition?.frame_sizes||(model === 'wan22-5b' ? wan22Sizes : sizes);
  if (Object.hasOwn(presets, ratio)) return presets[ratio];
  if (ratio !== 'auto' || !source || !Number.isFinite(source.width) || !Number.isFinite(source.height) || source.width <= 0 || source.height <= 0) throw new Error('A starting photo is required to match its frame.');
  const rotated = [5, 6, 7, 8].includes(source.orientation);
  const width = rotated ? source.height : source.width, height = rotated ? source.width : source.height;
  const [landscapeWidth, landscapeHeight] = presets['16:9'];
  const alignment = definition?.spatial_multiple||(model === 'wan22-5b' ? 32 : 16);
  const scale = Math.min(landscapeWidth / Math.max(width, height), Math.sqrt(landscapeWidth * landscapeHeight / (width * height)));
  return [width, height].map(size => Math.max(alignment, Math.round(size * scale / alignment) * alignment));
}

function buildVideoWorkflow(settings, id) {
  const model = videoModels.find(item => item.id === settings.model);
  if (!model) throw new Error('Unsupported video model');
  if (model.mode === 'image' && !settings.referenceImage) throw new Error('A reference photo is required');
  if (model.mode === 'text' && settings.referenceImage) throw new Error('This model accepts text only');
  if(settings.endImage&&!model.supports_end_frame)throw new Error('This model does not support an ending photo');
  if(settings.controlVideo&&!model.supports_control_video)throw new Error('This model does not support a motion-guide video');
  if(model.engine)return buildExtendedVideoWorkflow(settings,id,model);
  const node = (class_type, inputs) => ({ class_type, inputs });
  const graph = {
    '3': node('UNETLoader', { unet_name: model.unet, weight_dtype: 'default' }),
    '4': node('CLIPLoader', { clip_name: encoder, type: 'wan', device: 'default' }),
    '5': node('VAELoader', { vae_name: model.vae }),
    '6': node('CLIPTextEncode', { text: settings.prompt, clip: ['4', 0] }),
    '7': node('CLIPTextEncode', { text: settings.negative_prompt || '', clip: ['4', 0] }),
    '10': node('ModelSamplingSD3', { model: ['3', 0], shift: model.shift }),
    '12': node(model.id === 'wan22-5b' ? 'Wan22ImageToVideoLatent' : 'EmptyHunyuanLatentVideo', {
      ...(model.id === 'wan22-5b' ? { vae: ['5', 0] } : {}), width: settings.width, height: settings.height, length: settings.frames, batch_size: 1
    }),
    '17': node('KSampler', { model: ['10', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['12', 0], seed: settings.seed,
      steps: model.steps, cfg: model.cfg, sampler_name: 'uni_pc', scheduler: 'simple', denoise: 1 }),
    // Match the model's reference workflow instead of forcing small spatial
    // and temporal tiles on every clip. ComfyUI manages VAE memory internally.
    '18': node('VAEDecode', { samples: ['17', 0], vae: ['5', 0] }),
    '20': node('CreateVideo', { images: ['18', 0], fps: model.fps }),
    '19': node('SaveVideo', { video: ['20', 0], filename_prefix: `Photo-Studio/video-${id}`, format: 'mp4', 'format.codec': 'h264' })
  };
  if (settings.referenceImage) {
    graph['1'] = node('LoadImage', { image: settings.referenceImage });
    if (model.id === 'wan22-5b') graph['12'].inputs.start_image = ['1', 0];
    else {
      graph['8'] = node('CLIPVisionLoader', { clip_name: 'clip_vision_h.safetensors' });
      graph['9'] = node('CLIPVisionEncode', { clip_vision: ['8', 0], image: ['1', 0], crop: 'center' });
      graph['12'] = node('WanImageToVideo', { positive: ['6', 0], negative: ['7', 0], vae: ['5', 0], width: settings.width, height: settings.height,
        length: settings.frames, batch_size: 1, start_image: ['1', 0], clip_vision_output: ['9', 0] });
      graph['17'].inputs.positive = ['12', 0]; graph['17'].inputs.negative = ['12', 1]; graph['17'].inputs.latent_image = ['12', 2];
    }
  }
  return graph;
}

function videoWorkflowVariants(model){
 const variants=(model.mode==='both'?[undefined,'check.png']:[model.mode==='image'?'check.png':undefined]).map(referenceImage=>({referenceImage}));
 if(model.supports_end_frame)variants.push({referenceImage:'check.png',endImage:'end.png'});
 if(model.supports_control_video)variants.push({referenceImage:'check.png',controlVideo:'inventory.mp4',control_mode:'edges'});
 return variants;
}

function installedVideoModels(info) {
  // Retain retired definitions for persisted jobs, but never offer them for new work.
  return videoModels.filter(model => !model.retired).filter(model => {
    const variants = videoWorkflowVariants(model);
    return variants.every(variant => Object.values(buildVideoWorkflow({ model: model.id, prompt: 'Inventory check', width: 512, height: 288, frames: 33, seed: 1, ...variant }, 'check')).every(node => {
      const schema = info[node.class_type];
      if (!schema) return false;
      return ['unet_name','clip_name','clip_name1','clip_name2','vae_name','ckpt_name','text_encoder','lora_name','weight_dtype'].every(key=>{if(!(key in node.inputs))return true;const field=schema.input?.required?.[key]||schema.input?.optional?.[key],options=Array.isArray(field?.[0])?field[0]:field?.[1]?.options;return options?.includes(node.inputs[key]);});
    }));
  }).map(({ id, name, mode, description, fps,experimental,continuation,recommended,max_segment_seconds,frame_sizes:presets,supports_end_frame,supports_control_video,requires_control_video,single_segment }) => {
    const native = presets||(id === 'wan22-5b' ? wan22Sizes : sizes);
    const measured={'wan22-comfy-i2v':{seconds:5.0625,width:704,height:400,wall_seconds:50.822},'wan22-fast':{seconds:6.0625,width:832,height:480,wall_seconds:104.424},'wan22-fast-hd':{seconds:6.0625,width:1280,height:720,wall_seconds:375.365}}[id];
    return { id, name, mode, description, fps,...(measured?{benchmark:{...measured,date:'2026-12-28',mode:'image'}}:{}),supports_end_frame:!!supports_end_frame,supports_control_video:!!supports_control_video,requires_control_video:!!requires_control_video,karaoke_compatible:!requires_control_video,single_segment:!!single_segment,evidence:experimental?'experimental':'workflow-checked',experimental:!!experimental,recommended:!!recommended,max_segment_seconds:max_segment_seconds||5,continuation_model:continuation,render_frame_sizes: native,
      frame_sizes: Object.fromEntries(Object.entries(native).map(([ratio, [width, height]]) => [ratio, videoOutputDimensions(ratio, width, height)])) };
  });
}
module.exports = { videoModels, buildVideoWorkflow, installedVideoModels, sizes, videoDimensions, videoOutputDimensions, planVideoSegments, videoDurations, workflowVersion, videoWorkflowVariants };
