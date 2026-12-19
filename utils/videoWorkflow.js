const videoModels = [
  { id: 'wan21-small', name: 'Wan 2.1 · 1.3B', mode: 'text', description: 'Lightweight text-to-video. A good starting point.', unet: 'Wan2_1-T2V-1_3B_bf16.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 30, cfg: 6, shift: 8 },
  { id: 'wan22-5b', name: 'Wan 2.2 · 5B', mode: 'both', description: 'Create a video from text or animate a reference photo.', unet: 'wan2.2_ti2v_5B_fp16.safetensors', vae: 'wan2.2_vae.safetensors', fps: 24, steps: 20, cfg: 5, shift: 8 },
  { id: 'wan21-large', name: 'Wan 2.1 · 14B', mode: 'text', description: 'Larger text-to-video model. More memory and processing time.', unet: 'Wan2_1-T2V-14B_fp8_e4m3fn.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 20, cfg: 6, shift: 8 },
  { id: 'wan21-photo', name: 'Wan 2.1 · 14B Photo to video', mode: 'image', description: 'Animate a reference photo. A starting photo is required.', unet: 'Wan2_1-I2V-14B-480P_fp8_e5m2.safetensors', vae: 'wan_2.1_vae.safetensors', fps: 16, steps: 20, cfg: 6, shift: 8 }
];
const encoder = 'umt5_xxl_fp8_e4m3fn_scaled.safetensors';
const sizes = { '16:9': [832, 480], '9:16': [480, 832], '1:1': [640, 640] };
const wan22Sizes = { '16:9': [1280, 704], '9:16': [704, 1280], '1:1': [960, 960] };
const workflowVersion = 3;
const videoDurations = [2, 3, 5, 8, 10, 15, 20, 30, 60];
const transitionFrames = 4;

function videoOutputDimensions(ratio, width, height) {
  if (ratio === '16:9') return [width, Math.round(width * 9 / 16 / 2) * 2];
  if (ratio === '9:16') return [Math.round(height * 9 / 16 / 2) * 2, height];
  return [width, height];
}

function planVideoSegments(modelId, seconds) {
  const model = videoModels.find(item => item.id === modelId);
  if (!model || !videoDurations.includes(seconds)) throw new Error('Unsupported video duration or model');
  const targetFrames = seconds * model.fps, maxFrames = 5 * model.fps + 1;
  let count = 1;
  // Every new section repeats its reference frame. Drop that frame and use a
  // short overlap, budgeting extra generated frames so the requested duration
  // is retained exactly after blending.
  while (count * maxFrames - (count - 1) * (transitionFrames + 1) < targetFrames) count++;
  const rawTarget = targetFrames + (count - 1) * (transitionFrames + 1);
  const frames = Math.min(maxFrames, Math.max(17, Math.ceil((rawTarget / count - 1) / 4) * 4 + 1));
  const continuation = model.mode === 'text' ? 'wan21-photo' : model.id;
  return { targetFrames, transitionFrames: count > 1 ? transitionFrames : 0,
    segments: Array.from({ length: count }, (_, index) => ({ index, model: index ? continuation : model.id, frames, state: 'pending' })) };
}

function videoDimensions(ratio, source, model = 'wan21-small') {
  const presets = model === 'wan22-5b' ? wan22Sizes : sizes;
  if (Object.hasOwn(presets, ratio)) return presets[ratio];
  if (ratio !== 'auto' || !source || !Number.isFinite(source.width) || !Number.isFinite(source.height) || source.width <= 0 || source.height <= 0) throw new Error('A starting photo is required to match its frame.');
  const rotated = [5, 6, 7, 8].includes(source.orientation);
  const width = rotated ? source.height : source.width, height = rotated ? source.width : source.height;
  const [landscapeWidth, landscapeHeight] = presets['16:9'];
  const alignment = model === 'wan22-5b' ? 32 : 16;
  const scale = Math.min(landscapeWidth / Math.max(width, height), Math.sqrt(landscapeWidth * landscapeHeight / (width * height)));
  return [width, height].map(size => Math.max(alignment, Math.round(size * scale / alignment) * alignment));
}

function buildVideoWorkflow(settings, id) {
  const model = videoModels.find(item => item.id === settings.model);
  if (!model) throw new Error('Unsupported video model');
  if (model.mode === 'image' && !settings.referenceImage) throw new Error('A reference photo is required');
  if (model.mode === 'text' && settings.referenceImage) throw new Error('This model accepts text only');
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

function installedVideoModels(info) {
  return videoModels.filter(model => {
    const variants = model.mode === 'both' ? [undefined, 'check.png'] : [model.mode === 'image' ? 'check.png' : undefined];
    return variants.every(referenceImage => Object.values(buildVideoWorkflow({ model: model.id, prompt: 'Inventory check', width: 512, height: 288, frames: 33, seed: 1, referenceImage }, 'check')).every(node => {
      const schema = info[node.class_type];
      if (!schema) return false;
      return ['unet_name', 'clip_name', 'vae_name'].every(key => !(key in node.inputs) || schema.input?.required?.[key]?.[0]?.includes(node.inputs[key]));
    }));
  }).map(({ id, name, mode, description, fps }) => {
    const native = id === 'wan22-5b' ? wan22Sizes : sizes;
    return { id, name, mode, description, fps, render_frame_sizes: native,
      frame_sizes: Object.fromEntries(Object.entries(native).map(([ratio, [width, height]]) => [ratio, videoOutputDimensions(ratio, width, height)])) };
  });
}
module.exports = { videoModels, buildVideoWorkflow, installedVideoModels, sizes, videoDimensions, videoOutputDimensions, planVideoSegments, videoDurations, workflowVersion };
