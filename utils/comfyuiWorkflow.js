const defaultPrompt = 'Restore this old photograph into a clean, sharp, natural photograph. Remove scan noise, dust and scratches. Improve clarity and balanced lighting gently. Clean and sharpen the existing clothing fabric, removing photographic stains, scratches and fading. Match the original outfit, neckline, garment silhouette, colors, patterns and accessories exactly. Preserve natural folds and shading. Do not add fabric, collars, buttons, layers, patterns or decorations that are absent from the original. Do not replace or redesign the clothes or make the fabric look plastic. Preserve the same person, facial proportions, age, expression, pose, background and composition. Preserve the original colors or black-and-white appearance. Keep realistic skin texture. Do not beautify, change identity, add objects, text or watermarks.';

// Retain the original restoration rendering brief, without content restrictions.
const kleinQualityPrompt = 'Restore this old photograph into a clean, sharp, natural photograph. Remove scan noise, dust and scratches. Improve clarity and balanced lighting gently. Clean and sharpen fabric details, removing photographic stains, scratches and fading. Render natural folds and shading. Keep realistic skin texture. Use the source photograph as the reference for fine detail, exposure and tonal transitions in areas not changed by the user.';
const kleinDefaultPrompt = `${kleinQualityPrompt} For details the user has not requested to change, use the source photograph as the appearance reference: facial proportions, expression, hair texture, fabric weave, garment shape, accessories, natural folds, shading and background detail. Keep the reference lighting direction and source-level skin texture in those unchanged areas. Restore photographic damage separately from healthy texture. Explicit user edits override these restoration preferences for the affected person or area. Follow the selected output settings.`;

const identityGuard = 'Identity preservation is required for every person in the image. Preserve the same ethnicity, original natural skin tone, facial structure, eye shape, nose, lips, hair texture, age and distinctive features shown in the source. Do not change race or ethnicity, lighten or darken skin, reshape facial features, or apply beauty standards. Correct photographic fading or color casts without changing the person\'s natural complexion. For black-and-white photos, preserve monochrome unless colorization is explicitly requested; do not guess ethnicity or skin color from the image. When a facial detail is unclear, retain its original appearance rather than inventing a different face. These identity requirements take precedence over additional editing instructions.';


const editingGuard = 'Apply the explicit user edits. Preserve the same subject and source details that the user has not requested to change. Preservation defaults must not undo requested changes to clothing, appearance or expression. Keep each person-specific edit scoped to its selected person.';

function instructionText(options) {
  if (typeof options.effectivePrompt === 'string') return options.effectivePrompt;
  const prompt = options.prompt ?? (options.model === 'qwen' ? defaultPrompt : kleinDefaultPrompt);
  return `${prompt}${options.model !== 'qwen' || options.useGuidance === false ? '' : `\n\n${options.userEdits ? editingGuard : identityGuard}`}${options.negativePrompt ? `\n\nUser negative prompt — avoid the following: ${options.negativePrompt}` : ''}`;
}

function buildWorkflow(image, options = {}) {
  if (options.preset === 'lotus') return require('./lotusComfyuiWorkflow').buildWorkflow(image, options);
  if (options.model === 'qwen') return buildQwenWorkflow(image, options);
  if (options.model && options.model !== 'klein') throw new Error('Invalid AI model');
  const node = (classType, inputs, title) => ({ class_type: classType, inputs, _meta: { title } });
  const seed = options.seed ?? 20261202;
  const megapixels = options.megapixels ?? 0.75;
  return {
    '1': node('LoadImage', { image }, 'Original photo'),
    '2': node('ImageScaleToTotalPixels', { image: ['1', 0], upscale_method: 'lanczos', megapixels, resolution_steps: 16 }, 'Preview resolution'),
    '3': node('UNETLoader', { unet_name: 'flux-2-klein-4b.safetensors', weight_dtype: 'default' }, 'FLUX.2 Klein 4B distilled'),
    '4': node('CLIPLoader', { clip_name: 'qwen_3_4b.safetensors', type: 'flux2', device: 'default' }, 'Prompt encoder'),
    '5': node('VAELoader', { vae_name: 'flux2-vae.safetensors' }, 'Image encoder'),
    '6': node('CLIPTextEncode', { text: instructionText(options), clip: ['4', 0] }, 'Restoration instructions'),
    '7': options.negativePrompt ? node('CLIPTextEncode', { text: options.negativePrompt, clip: ['4', 0] }, 'User negative prompt') : node('ConditioningZeroOut', { conditioning: ['6', 0] }, 'Empty negative conditioning'),
    '8': node('VAEEncode', { pixels: ['2', 0], vae: ['5', 0] }, 'Encode reference photo'),
    '9': node('ReferenceLatent', { conditioning: ['6', 0], latent: ['8', 0] }, 'Preserve source reference'),
    '10': node('ReferenceLatent', { conditioning: ['7', 0], latent: ['8', 0] }, 'Negative source reference'),
    '11': node('GetImageSize', { image: ['2', 0] }, 'Preserve aspect ratio'),
    '12': node('EmptyFlux2LatentImage', { width: ['11', 0], height: ['11', 1], batch_size: 1 }, 'Output dimensions'),
    '13': node('Flux2Scheduler', { steps: 4, width: ['11', 0], height: ['11', 1] }, 'Four-step schedule'),
    '14': node('CFGGuider', { model: ['3', 0], positive: ['9', 0], negative: ['10', 0], cfg: 1 }, 'Reference-guided generation'),
    '15': node('RandomNoise', { noise_seed: seed }, 'Repeatable seed'),
    '16': node('KSamplerSelect', { sampler_name: 'euler' }, 'Euler sampler'),
    '17': node('SamplerCustomAdvanced', { noise: ['15', 0], guider: ['14', 0], sampler: ['16', 0], sigmas: ['13', 0], latent_image: ['12', 0] }, 'Restore photo'),
    '18': node('VAEDecode', { samples: ['17', 0], vae: ['5', 0] }, 'Decode restored photo'),
    '19': node('SaveImage', { images: ['18', 0], filename_prefix: 'Lotus-Restoration/restored' }, 'Save a separate PNG')
  };
}

function buildQwenWorkflow(image, options) {
  const node = (classType, inputs) => ({ class_type: classType, inputs });
  const graph = {
    '1': node('LoadImage', { image }),
    '2': node('ImageScaleToTotalPixels', { image: ['1', 0], upscale_method: 'lanczos', megapixels: options.megapixels ?? 0.75, resolution_steps: 16 }),
    '3': node('UNETLoader', { unet_name: 'qwen_image_edit_2511_bf16.safetensors', weight_dtype: 'fp8_e4m3fn' }),
    '4': node('CLIPLoader', { clip_name: 'qwen_2.5_vl_7b_fp8_scaled.safetensors', type: 'qwen_image', device: 'default' }),
    '5': node('VAELoader', { vae_name: 'qwen_image_vae.safetensors' }),
    // Supplying vae here silently scales reference latents to ~1 MP, even
    // when the output is a smaller preview. Bind our exact output-sized
    // latent explicitly below instead, keeping spatial coordinates aligned.
    '6': node('TextEncodeQwenImageEditPlus', { clip: ['4', 0], image1: ['2', 0], prompt: instructionText(options) }),
      '7': node('TextEncodeQwenImageEditPlus', { clip: ['4', 0], image1: ['2', 0], prompt: options.negativePrompt || '' }),
    '8': node('VAEEncode', { pixels: ['2', 0], vae: ['5', 0] }),
    '9': node('LoraLoaderModelOnly', { model: ['3', 0], lora_name: 'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors', strength_model: 1 }),
    '10': node('ModelSamplingAuraFlow', { model: ['9', 0], shift: 3.1 }),
    '11': node('CFGNorm', { model: ['10', 0], strength: 1 }),
    '12': node('KSampler', { model: ['11', 0], positive: ['15', 0], negative: ['16', 0], latent_image: ['8', 0], seed: options.seed ?? 20261202, steps: 4, cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 }),
    '13': node('ReferenceLatent', { conditioning: ['6', 0], latent: ['8', 0] }),
    '14': node('ReferenceLatent', { conditioning: ['7', 0], latent: ['8', 0] }),
    '15': node('FluxKontextMultiReferenceLatentMethod', { conditioning: ['13', 0], reference_latents_method: 'index_timestep_zero' }),
    '16': node('FluxKontextMultiReferenceLatentMethod', { conditioning: ['14', 0], reference_latents_method: 'index_timestep_zero' }),
    '18': node('VAEDecode', { samples: ['12', 0], vae: ['5', 0] }),
    '19': node('SaveImage', { images: ['18', 0], filename_prefix: 'Lotus-Restoration/restored' })
  };
  return graph;
}

module.exports = { buildWorkflow, defaultPrompt, kleinDefaultPrompt, kleinQualityPrompt, identityGuard, editingGuard };
