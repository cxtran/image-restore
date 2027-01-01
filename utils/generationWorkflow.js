const { buildWorkflow } = require('./comfyuiWorkflow');
const models = require('../public/generation-models');

function buildGenerationWorkflow({ prompt, negative_prompt = '', width, height, seed, model = 'klein', referenceImage }, id) {
  const definition = models.find(item => item.id === model);
  if (!definition) throw new Error('Unsupported generation model');
  // Guidance-one models do not subtract negative conditioning. Include the
  // user's exclusions in their instruction too, without changing model tuning.
  if (negative_prompt && (model === 'klein' || (model === 'qwen' && referenceImage) || definition.cfg === 1)) prompt = `${prompt}\n\nAvoid the following: ${negative_prompt}`;
  const klein=definition.family==='klein',qwen=definition.family==='qwen';
  const finishKlein=graph=>{graph['3'].inputs.unet_name=definition.unet||'flux-2-klein-4b.safetensors';graph['13'].inputs.steps=definition.steps||4;graph['14'].inputs.cfg=definition.cfg||1;return graph;};
  if (!klein && !qwen) return buildAdditionalWorkflow({ prompt, negative_prompt, width, height, seed, referenceImage }, id, definition);
  if (referenceImage) {
    if (!klein && !qwen) throw new Error('Unsupported generation model');
    const graph = buildWorkflow(referenceImage, { model:klein?'klein':'qwen', effectivePrompt: prompt, negativePrompt: negative_prompt, seed, megapixels: width * height / 1000000 });
    if (qwen) {
      graph['22'] = { class_type: 'EmptySD3LatentImage', inputs: { width, height, batch_size: 1 } };
      graph['12'].inputs.latent_image = ['22', 0];
    } else {
      graph['12'].inputs = { width, height, batch_size: 1 };
      graph['13'].inputs = { steps: 4, width, height };
    }
    graph['19'].inputs.filename_prefix = `Photo-Studio/generated-${id}`;
    return klein?finishKlein(graph):graph;
  }
  if (qwen) return buildQwenGenerationWorkflow({ prompt, negative_prompt, width, height, seed, steps:definition.steps, cfg:definition.cfg }, id);
  if (!klein) throw new Error('Unsupported generation model');
  const graph = buildWorkflow('', { model: 'klein', effectivePrompt: prompt, negativePrompt: negative_prompt, seed });
  // Klein supports text-only generation using the same model and encoder.
  // Start with empty latents and plain text conditioning, without a source photo.
  for (const node of ['1', '2', '8', '9', '10', '11']) delete graph[node];
  graph['12'].inputs = { width, height, batch_size: 1 };
  graph['13'].inputs = { steps: 4, width, height };
  graph['14'].inputs.positive = ['6', 0];
  graph['14'].inputs.negative = ['7', 0];
  graph['19'].inputs.filename_prefix = `Photo-Studio/generated-${id}`;
  return finishKlein(graph);
}
function buildAdditionalWorkflow({ prompt, negative_prompt, width, height, seed, referenceImage }, id, definition) {
  const node = (class_type, inputs) => ({ class_type, inputs });
  const checkpoint = !!definition.checkpoint;
  const flux = definition.family === 'flux';
  const clip = checkpoint ? ['3', 1] : ['4', 0];
  const vae = checkpoint ? ['3', 2] : ['5', 0];
  const graph = {
    '3': checkpoint ? node('CheckpointLoaderSimple', { ckpt_name: definition.checkpoint }) : node('UNETLoader', { unet_name: definition.unet, weight_dtype: 'default' }),
    '6': node('CLIPTextEncode', { text: prompt, clip }),
    '7': node('CLIPTextEncode', { text: negative_prompt, clip }),
    '12': node(checkpoint && definition.family!=='sd3' ? 'EmptyLatentImage' : 'EmptySD3LatentImage', { width, height, batch_size: 1 }),
    '17': node('KSampler', { model: ['3', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['12', 0], seed,
      steps: definition.steps, cfg: definition.cfg, sampler_name: definition.sampler || (checkpoint ? 'dpmpp_2m' : 'euler'), scheduler: definition.scheduler || (checkpoint ? 'karras' : 'simple'), denoise: referenceImage ? 0.65 : 1 }),
    '18': node('VAEDecode', { samples: ['17', 0], vae }),
    '19': node('SaveImage', { images: ['18', 0], filename_prefix: `Photo-Studio/generated-${id}` })
  };
  if (!checkpoint) {
    graph['4'] = flux ? node('DualCLIPLoader', { clip_name1: 'clip_l.safetensors', clip_name2: 't5xxl_fp16.safetensors', type: 'flux', device: 'default' }) :
      node('CLIPLoader', { clip_name: definition.encoder, type: definition.encoderType, device: 'default' });
    graph['5'] = node('VAELoader', { vae_name: 'ae.safetensors' });
    if (flux) {
      graph['9'] = node('FluxGuidance', { conditioning: ['6', 0], guidance: 3.5 });
      graph['17'].inputs.positive = ['9', 0];
    } else {
      graph['10'] = node('ModelSamplingAuraFlow', { model: ['3', 0], shift: 3 });
      graph['17'].inputs.model = ['10', 0];
    }
  }
  if (referenceImage) {
    graph['1'] = node('LoadImage', { image: referenceImage });
    graph['2'] = node('ImageScale', { image: ['1', 0], upscale_method: 'lanczos', width, height, crop: 'center' });
    graph['8'] = node('VAEEncode', { pixels: ['2', 0], vae });
    graph['17'].inputs.latent_image = ['8', 0];
  }
  return graph;
}
function buildQwenGenerationWorkflow({ prompt, negative_prompt, width, height, seed, steps = 20, cfg = 4 }, id) {
  const node = (class_type, inputs) => ({ class_type, inputs });
  return {
    '3': node('UNETLoader', { unet_name: 'qwen_image_fp8_e4m3fn.safetensors', weight_dtype: 'default' }),
    '4': node('CLIPLoader', { clip_name: 'qwen_2.5_vl_7b_fp8_scaled.safetensors', type: 'qwen_image', device: 'default' }),
    '5': node('VAELoader', { vae_name: 'qwen_image_vae.safetensors' }),
    '6': node('CLIPTextEncode', { text: prompt, clip: ['4', 0] }),
    '7': node('CLIPTextEncode', { text: negative_prompt, clip: ['4', 0] }),
    '10': node('ModelSamplingAuraFlow', { model: ['3', 0], shift: 3.1 }),
    '12': node('EmptySD3LatentImage', { width, height, batch_size: 1 }),
    '17': node('KSampler', { model: ['10', 0], positive: ['6', 0], negative: ['7', 0], latent_image: ['12', 0], seed,
      steps, cfg, sampler_name: 'euler', scheduler: 'simple', denoise: 1 }),
    '18': node('VAEDecode', { samples: ['17', 0], vae: ['5', 0] }),
    '19': node('SaveImage', { images: ['18', 0], filename_prefix: `Photo-Studio/generated-${id}` })
  };
}
module.exports = { buildGenerationWorkflow };
