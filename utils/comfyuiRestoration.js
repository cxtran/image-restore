const { compareComposition } = require('./restorationComposition');
const { profileInstructions } = require('./restorationProfile');
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs/promises');
const FormData = require('form-data');
const sharp = require('sharp');
const { Readable } = require('stream');
const { buildWorkflow, defaultPrompt, kleinDefaultPrompt, kleinQualityPrompt } = require('./comfyuiWorkflow');
const { naturalColor, resolveColorMode, preserveOutputColor, hasColor } = require('./restorationColor');

const { createInputCache } = require('./restorationInputCache');
const { trackProgress } = require('./comfyuiProgress');
const { createRestorationScheduler } = require('./restorationScheduler');

const warning = 'Generative AI reconstructs face and clothing details. Compare with the original before applying.';

function createComfyuiRestoration(deps = {}) {
  const api = deps.client || axios.create({
    baseURL: process.env.COMFYUI_URL || 'https://comfyui.photokia.com',
    timeout: 30000, maxBodyLength: 50 * 1024 * 1024, maxContentLength: 50 * 1024 * 1024
  });
  const inputs = createInputCache({ now: deps.now });
  const trackers = new Map();
  const scheduler = deps.scheduler || (!deps.client ? createRestorationScheduler({ probe: async id => {
    const history = (await api.get(`/history/${id}`, { timeout: 3000 })).data[id];
    return !!history?.status?.completed;
  } }) : null);
  function stopTracking(id) { trackers.get(id)?.close(); trackers.delete(id); scheduler?.finished(id); }
  const now = deps.now || Date.now;
  let availability = false, checkedUntil = 0, checking = null, lastHealthy = 0, failures = 0;
  async function available() {
    if (now() < checkedUntil) return availability;
    if (!checking) checking = (async () => {
      try {
        const result = await api.get('/system_stats', { timeout: 5000 });
        if (typeof result.data?.system?.comfyui_version !== 'string') throw new Error('Invalid AI health response');
        availability = true; lastHealthy = now(); failures = 0;
      } catch (_) {
        failures++;
        // Loading Qwen and a tunnel hiccup must not immediately erase the
        // selected AI workflow. Grace is bounded; powered-off PCs still hide.
        availability = availability && failures < 2 && now() - lastHealthy < 30000;
      }
      checkedUntil = now() + (failures ? 3000 : 10000);
      return availability;
    })();
    try { return await checking; }
    finally { checking = null; }
  }

  async function prepareInput(source, qwen, side, highQuality = false, aspectRatio = 'original') {
    let normalized = await sharp(source, { limitInputPixels: 40000000 })
      .rotate().resize(side, side, { fit: 'inside', withoutEnlargement: qwen && !highQuality }).png().toBuffer({ resolveWithObject: true });
    let sourceRegion={x:0,y:0,width:1,height:1};
    if (aspectRatio !== 'original') {
      const [rw, rh] = aspectRatio.split(':').map(Number);
      const targetWidth = rw >= rh ? side : Math.max(1, Math.round(side * rw / rh));
      const targetHeight = rh >= rw ? side : Math.max(1, Math.round(side * rh / rw));
      const contained = await sharp(normalized.data).resize(targetWidth, targetHeight, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
      const dx = targetWidth - contained.info.width, dy = targetHeight - contained.info.height;
      sourceRegion={x:Math.floor(dx/2)/targetWidth,y:Math.floor(dy/2)/targetHeight,width:contained.info.width/targetWidth,height:contained.info.height/targetHeight};
      normalized = await sharp(contained.data).extend({ left: Math.floor(dx / 2), right: Math.ceil(dx / 2),
        top: Math.floor(dy / 2), bottom: Math.ceil(dy / 2), extendWith: 'mirror' }).png().toBuffer({ resolveWithObject: true });
    }
    const width = Math.ceil(normalized.info.width / 16) * 16;
    const height = Math.ceil(normalized.info.height / 16) * 16;
    // Qwen is trained around a 1 MP reference canvas. Keep reference and
    // sampling at that native scale; preview size is a download concern.
    const scale = qwen && !highQuality ? Math.sqrt(1024 * 1024 / (width * height)) : 1;
    const canvasWidth = qwen ? Math.max(16, Math.round(width * scale / 16) * 16) : width;
    const canvasHeight = qwen ? Math.max(16, Math.round(height * scale / 16) * 16) : height;
    let upload = normalized.data, contentSize;
    if (qwen) {
      const scaled = await sharp(normalized.data).resize(canvasWidth, canvasHeight, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
      contentSize = [scaled.info.width, scaled.info.height];
      // Pad rather than stretching or cropping the source. Undo the padding
      // and resize the entire generated frame back to the reviewed dimensions.
      upload = await sharp(scaled.data).extend({ top: 0, left: 0,
        right: canvasWidth - scaled.info.width, bottom: canvasHeight - scaled.info.height, extendWith: 'mirror' }).png().toBuffer();
    } else {
      // Klein also needs a 16-pixel canvas. Pad the unchanged reference rather
      // than independently rounding and stretching its two dimensions.
      contentSize = [normalized.info.width, normalized.info.height];
      upload = await sharp(normalized.data).extend({ top: 0, left: 0,
        right: canvasWidth - normalized.info.width, bottom: canvasHeight - normalized.info.height, extendWith: 'mirror' }).png().toBuffer();
    }
    const form = new FormData();
    form.append('image', upload, { filename: `lotus-input-${crypto.randomUUID()}.png`, contentType: 'image/png' });
    form.append('overwrite', 'false');
    const uploaded = (await api.post('/upload/image', form, { headers: form.getHeaders() })).data;
    if (typeof uploaded?.name !== 'string' || /[\\/\0]/.test(uploaded.name) || uploaded.subfolder) {
      throw Object.assign(new Error('Invalid AI upload response'), { status: 502 });
    }
    return { normalized, canvasWidth, canvasHeight, contentSize, sourceRegion, uploaded: uploaded.name, sourceHasColor: await hasColor(normalized.data) };
  }

  function isMissingInput(error, name) {
    const errors = error.response?.data?.node_errors?.['1']?.errors;
    return error.response?.status === 400 && Array.isArray(errors) && errors.some(item => {
      const detail = `${item.message || ''} ${item.details || ''}`;
      return detail.includes(name) && /invalid image file|not.*exist|not in list/i.test(detail);
    });
  }

  async function start(input, settings, mode, finalUpscale = false) {
    const id = crypto.randomUUID();
    const qwen = !finalUpscale && settings.ai_model === 'qwen';
    const highQuality = !finalUpscale && settings.ai_quality === 'high';
    const qwenHighQuality = qwen && highQuality;
    const source = await fs.readFile(input.file);
    const sourceMeta = finalUpscale ? await sharp(source).metadata() : null;
    const side = finalUpscale ? Math.max(sourceMeta.width, sourceMeta.height) : qwenHighQuality ? 768 : highQuality ? settings.ai_output_size : mode === 'preview' ? 768 : settings.ai_output_size;
    const aspectRatio = finalUpscale ? 'original' : settings.ai_aspect_ratio || 'original';
    const allowComposition = settings.ai_allow_composition || aspectRatio !== 'original';
    const key = crypto.createHash('sha256').update(source).update(`:${qwen}:${side}:${highQuality}:${aspectRatio}`).digest('hex');
    const prepare = () => prepareInput(source, qwen, side, highQuality && !qwen, aspectRatio);
    let prepared = await inputs.get(key, prepare);
    const { normalized, canvasWidth, canvasHeight, contentSize } = prepared;
    const rebuildColor = !finalUpscale && settings.ai_color_mode === 'color';
    const colorMode = settings.ai_color_mode === undefined && settings.action && settings.action !== 'restore' ? 'colorize' : rebuildColor ? 'colorize' : await resolveColorMode(normalized.data, settings.ai_prompt, prepared.sourceHasColor, settings.ai_color_mode);
    const frameGuard = 'Edit the entire original photograph in place. Preserve the full uncropped photograph, including its existing paper border and margins. Keep every person, head, foot, object and background feature at the same pixel position and scale. Keep the original camera framing and spacing. Do not zoom, crop, straighten, recompose or remove the photograph border. Restoration must stay inside the original frame.';
    const colorOnly = settings.action === 'color_only';
    const reduceWrinkles = settings.ai_reduce_wrinkles !== false;
    const restorationPrompt = reduceWrinkles && qwen ? defaultPrompt
      .replace('clean, sharp, natural photograph', 'clean, natural photograph with source-faithful detail')
      .replace('Keep realistic skin texture.', 'Retain the fine irregular skin texture and small tonal variations already visible in the source. Repair photographic damage locally without smoothing healthy skin or inventing pores.') : reduceWrinkles ? defaultPrompt
      .replace('clean, sharp, natural photograph', 'clean, natural photograph with gentle photographic detail')
      .replace('Keep realistic skin texture.', 'Keep skin softly photographic at the source image detail level. Preserve smooth tonal transitions on the forehead, cheeks and around the eyes. Sharpen clothing only; do not sharpen or invent skin microtexture.') : defaultPrompt;
    const qwenLighting = 'Produce a clear, naturally exposed photographic restoration. Recover readable midtones and shadow detail without washed-out highlights. Use balanced contrast and neutral white balance. Avoid dim, muddy or flat rendering, crushed shadows, halos and oversaturation. Preserve natural skin complexion and the original lighting direction. Match the source hair pigment, darkness, saturation and highlight placement exactly. Restore existing strands at their original color and brightness; keep the hairstyle and hairline unchanged. Treat the source photograph as the sole reference for hair appearance. Keep existing accessory edges clear and retain subtle photographic skin texture. Do not apply orange tanning, beauty retouching, waxy smoothing or a painted finish. Preserve the exact face outline, eye shape, mouth and apparent age from the source photograph. Respect any explicit lighting instructions from the user.';
    const sourcePrompt = !qwen && !colorOnly ? kleinDefaultPrompt : colorOnly ? 'Add only plausible neutral photographic color to this exact photograph. Do not restore, redraw, retouch or change any face, fabric, texture, luminance detail or position. Preserve the exact full frame.' : rebuildColor ? restorationPrompt.replace('Preserve the original colors or black-and-white appearance.',
      'Rebuild natural photographic colors. Remove faded, green, yellow and sepia scan discoloration instead of preserving it. Do not copy stains or color fringes into skin, hair or clothing.') : restorationPrompt;
    const useGuidance = settings.ai_use_guidance !== false;
    const userEdits=!qwen&&!!(settings.ai_prompt?.trim() || (settings.generative_mask&&settings.region_prompt?.trim()) || settings.people?.some(person=>['age','hair','mouth','clothing','marks','notes'].some(field=>person[field]?.trim())));
    const editPrompt='Edit the reference photograph according to the explicit user instructions. Make the requested changes clearly visible. Preserve only details not mentioned in the requested edits. '+(allowComposition?'Pose, camera framing and composition may change. Fill the output canvas naturally without mirrored padding or duplicate subjects.':'Keep the original camera framing and positions; apply the requested appearance changes in place.');
    const basePrompt = !qwen ? (useGuidance ? `${sourcePrompt}\n\n${userEdits ? editPrompt : ''}\n\n${allowComposition ? 'Changes to pose, camera framing and composition are allowed. Apply the requested changes and reconstruct the surrounding background naturally.' : ''}` : editPrompt) : userEdits ? editPrompt : allowComposition ? 'Edit the source photograph according to the user instructions. Changes to pose, camera framing and composition are allowed. Reconstruct the background naturally and fill the entire output canvas. Do not retain mirrored padding or duplicate subjects.' : !useGuidance ? 'Enhance this photograph according to the user instructions and selected settings.' : qwen ? `${frameGuard}\n\n${sourcePrompt}\n\n${qwenLighting}\n\n${frameGuard}` : sourcePrompt;
    const colorInstruction = colorOnly ? 'Add restrained natural colors and neutral white balance only. Do not restore, redraw or alter luminance detail.' : colorMode === 'colorize' ? 'Restore the photograph AND add natural photographic color in the same pass. Repair damage and improve clarity while keeping the same people and full composition. Match the original photographic brightness and tonal detail. Use neutral daylight white balance, believable restrained colors and natural skin tones. Keep neutral objects neutral. Avoid sepia, amber or orange casts, warm vintage filters, cinematic grading, underexposure and crushed shadows. Preserve the original lighting and natural complexion; do not lighten skin.' :
      colorMode === 'monochrome' ? 'Restore this photograph in black and white. Keep the entire restored output monochrome. Do not add color.' :
        'Restore this color photograph while preserving its existing colors and natural skin tones. Keep the output in color; do not convert it to black and white.';
    const wrinkleInstruction = reduceWrinkles && qwen ? 'Reduce only excessive or artificial wrinkle artifacts. Retain the natural age-appropriate lines and fine irregular skin texture visible in the source. Do not blur skin, erase expression lines, reshape facial features or make the person younger. Preserve photographic detail in the eyes and hair.' : reduceWrinkles ? 'Gently reduce excessive facial wrinkle artifacts while retaining natural photographic detail. Keep skin softly photographic at the source image detail level, with smooth tonal transitions on the forehead, cheeks and around the eyes. Recover clarity in eyes, hair and fabric separately. Follow explicit appearance instructions where they differ.' : '';
    const ethnicContext = require('./restorationEthnicity').ethnicityInstructions(settings.ai_ethnic_group);
    const qwenSkinInstruction = !qwen ? '' : colorMode === 'color' ?
      'Use the existing color photograph as the reference for skin hue, saturation and local tonal variation. Keep the source balance of red, yellow and neutral tones in the face. Repair damage without recoloring healthy skin. Preserve natural differences between cheeks, forehead, nose and lips. Keep the original lip color. Do not add a warm color grade, orange or bronze tint, blush, makeup, airbrushing or glossy skin. Retain source-visible fine texture without inventing pores or sharpening wrinkles.' :
      'Retain source-visible fine skin texture and local tonal variation without airbrushing, glossy skin, makeup, invented pores or sharpened wrinkles. Follow the requested color mode; when adding color, use restrained natural skin tones without an orange or bronze tint.';
    const colorPriority = settings.ai_color_mode ? 'The selected output color mode is required and overrides conflicting color requests in additional instructions.' : '';
    const frame=prepared.sourceRegion||{x:0,y:0,width:1,height:1};
    const referenceTransform={x:frame.width*contentSize[0]/canvasWidth,y:frame.height*contentSize[1]/canvasHeight,
      offsetX:frame.x*contentSize[0]/canvasWidth,offsetY:frame.y*contentSize[1]/canvasHeight};
    const selectedRegion=settings.selected_region?{
      x:referenceTransform.offsetX+settings.selected_region.x*referenceTransform.x,
      y:referenceTransform.offsetY+settings.selected_region.y*referenceTransform.y,
      width:settings.selected_region.width*referenceTransform.x,height:settings.selected_region.height*referenceTransform.y}:null;
    const regionInstruction = !settings.generative_mask ? '' : allowComposition ?
      `The owner selected a source region at normalized reference canvas coordinates: ${JSON.stringify(selectedRegion)}. Apply this correction to the corresponding subject or feature: ${settings.region_prompt}. These coordinates identify the source region, not its final output position. Follow that subject through the requested pose or framing changes. Reconstruct surrounding areas naturally; output pixels are not locked to source coordinates.` :
      `Edit only the region at normalized canvas coordinates (0 is left/top, 1 is right/bottom): ${JSON.stringify(selectedRegion)}. Selected correction requested by the owner: ${settings.region_prompt}. Keep the full frame and align all details to the source. The application will retain source pixels outside the selection.`;
    const personInstructions=require('./restorationRegions').personInstructions(settings.people,referenceTransform,allowComposition);
    const outputColorInstruction = !qwen && !colorOnly ? (colorMode === 'monochrome' ? 'Keep the output monochrome as selected.' : colorMode === 'colorize' ? (rebuildColor ? 'Rebuild natural photographic colors. Remove faded, green, yellow and sepia scan discoloration. Apply the requested local color changes.' : 'Restore the photograph AND add natural photographic color in the same pass. Match the source photographic brightness and tonal detail, with neutral daylight white balance and believable colors. Apply the requested local color changes.') : 'Restore this color photograph while preserving its existing colors and natural photographic tones, except where the user explicitly requests local color changes. Keep the source color mode.') : allowComposition ? (colorOnly ? 'Change color only, retaining source texture and detail wherever possible while following the requested pose and framing. Add restrained natural photographic color and neutral white balance.' : colorMode === 'monochrome' ? 'Output black and white.' : colorMode === 'colorize' ? 'Output natural photographic colors.' : 'Keep the source color palette.') : colorInstruction;
    const prompt = `${basePrompt}\n\n${profileInstructions(settings.ai_profile)}\n\n${ethnicContext}\n\n${settings.ai_prompt ? `Requested edits: ${settings.ai_prompt}\n\n` : ''}${colorOnly ? '' : wrinkleInstruction}\n\n${colorPriority}\n${outputColorInstruction}\n\n${regionInstruction}\n\n${personInstructions}${useGuidance && !userEdits && qwenSkinInstruction ? `\n\n${qwenSkinInstruction}` : ''}`;
    const graph = finalUpscale ? {
      '1': { class_type: 'LoadImage', inputs: { image: prepared.uploaded } },
      '3': { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x2.pth' } },
      '18': { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['3', 0], image: ['1', 0] } },
      '19': { class_type: 'SaveImage', inputs: { images: ['18', 0] } }
    } : buildWorkflow(prepared.uploaded, {
      preset: settings.ai_workflow_preset, prompt, effectivePrompt: settings._effective_positive_prompt, negativePrompt: settings.ai_negative_prompt || '', userEdits, useGuidance: useGuidance && !allowComposition, model: settings.ai_model || 'klein', seed: settings.ai_seed, megapixels: normalized.info.width * normalized.info.height / 1000000
    });
    // Reference and sampling must share this canvas. Qwen's preview cap is
    // applied after decoding, not by shrinking only its output latent.
    if (!finalUpscale) graph['2'] = { class_type: 'ImageScale', inputs: { image: ['1', 0], upscale_method: 'lanczos',
      width: canvasWidth, height: canvasHeight, crop: 'disabled' } };
    if (qwenHighQuality) {
      // Restore on the same native canvas as Standard. Enlarge the decoded
      // restoration rather than asking diffusion to redraw a larger face.
      graph['20'] = { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x2.pth' } };
      graph['21'] = { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['20', 0], image: ['18', 0] } };
      graph['19'].inputs.images = ['21', 0];
    }
    graph['19'].inputs.filename_prefix = `Lotus-Restoration/lotus-${id}`;
    let result;
    const tracker = deps.trackProgress ? deps.trackProgress(id) : !deps.client ? trackProgress(api.defaults.baseURL, id) : null;
    if (tracker) { trackers.set(id, tracker); await tracker.ready; }
    const submit = async () => {
      try {
        try {
          result = (await api.post('/prompt', { prompt: graph, prompt_id: id, client_id: id })).data;
        } catch (error) {
          // Retry only a confirmed validation rejection for our missing input.
          // Network/5xx ambiguity still uses the own-job recovery below.
          if (!isMissingInput(error, prepared.uploaded)) throw error;
          inputs.invalidate(key, prepared);
          prepared = await inputs.get(key, prepare);
          graph['1'].inputs.image = prepared.uploaded;
          result = (await api.post('/prompt', { prompt: graph, prompt_id: id, client_id: id })).data;
        }
      } catch (error) {
        // A lost response may follow an accepted submission. Never blindly submit twice.
        if (error.response && error.response.status < 500 && error.response.status !== 408) { stopTracking(id); throw error; }
        try {
          const [history, queue] = await Promise.all([api.get(`/history/${id}`), api.get('/queue')]);
          const known = history.data[id] || [...(queue.data.queue_running || []), ...(queue.data.queue_pending || [])].some(item => item[1] === id);
          if (!known) throw error;
          result = { prompt_id: id };
        } catch (recoveryError) { stopTracking(id); throw recoveryError; }
      }
      if (result?.prompt_id !== id) {
        stopTracking(id);
        // This requires ComfyUI's client-assigned job IDs to keep cancellation scoped.
        throw Object.assign(new Error('Update ComfyUI to support client-assigned job IDs'), { status: 502 });
      }
      return result;
    };
    if (scheduler) await scheduler.run(finalUpscale ? 'upscale' : settings.ai_model || 'klein', !finalUpscale && settings._batch_remaining > 0 ? settings._batch_id : null, id, submit);
    else await submit();
    const outputScale = finalUpscale || qwenHighQuality ? settings.ai_output_size / Math.max(normalized.info.width, normalized.info.height) : 1;
    return { id, remote: { promptId: id, allowComposition: !!allowComposition, uploaded: prepared.uploaded, started: Date.now(), colorMode,
      ...(!finalUpscale ? { generation: {
        positive_prompt: graph['6'].inputs.text ?? graph['6'].inputs.prompt,
        negative_prompt: settings.ai_negative_prompt || '', workflow: structuredClone(graph)
      } } : {}),
      ...(finalUpscale ? { finalUpscale: true, finalWorkflow: structuredClone(graph) } : {}),
      imageSize: [normalized.info.width, normalized.info.height], canvasSize: [canvasWidth, canvasHeight], contentSize,
      ...(finalUpscale || qwenHighQuality ? {
        imageSize: [Math.max(1, Math.round(normalized.info.width * outputScale)), Math.max(1, Math.round(normalized.info.height * outputScale))],
        canvasSize: [canvasWidth * 2, canvasHeight * 2], contentSize: contentSize.map(value => value * 2)
      } : {}),
      ...(settings.ai_model === 'qwen' ? { reference: normalized.data } : {}) } };
  }

  async function status(job) {
    const id = job.remote.promptId;
    if (job.remote.cancelled) return { state: 'cancelled', status: 'Cancelled', progress: 0 };
    const history = (await api.get(`/history/${id}`, { timeout: 15000 })).data[id];
    if (history) {
      const messages = history.status?.messages || [];
      const interrupted = messages.some(([type]) => type === 'execution_interrupted');
      if (interrupted || history.status?.status_str === 'error') {
        stopTracking(id);
        return { state: interrupted ? 'cancelled' : 'error', progress: 0,
          status: interrupted ? 'Cancelled' : 'Generative restoration failed. Check ComfyUI and try again.' };
      }
      const image = history.outputs?.['19']?.images?.[0];
      if (image) {
        stopTracking(id);
        if (!image.filename?.startsWith(`lotus-${id}_`) || !/^lotus-[a-f0-9-]+_\d+_\.png$/.test(image.filename) || image.subfolder !== 'Lotus-Restoration' || image.type !== 'output') {
          throw Object.assign(new Error('Invalid AI image response'), { status: 502 });
        }
        job.remote.output = image;
        const begin = messages.find(([type]) => type === 'execution_start')?.[1]?.timestamp;
        const end = messages.find(([type]) => type === 'execution_success')?.[1]?.timestamp;
        const processing = Number.isFinite(begin) && Number.isFinite(end) ? Math.max(0, (end - begin) / 1000) : (Date.now() - job.remote.started) / 1000;
        return { state: 'done', status: 'Done', progress: 100, warnings: [warning],
          timings: { [job.remote.finalUpscale ? 'esrgan' : 'generative']: processing, processing, total: (Date.now() - job.created) / 1000 },
          preview_max_side: job.mode === 'preview' ? 768 : null };
      }
      if (history.status?.completed) { stopTracking(id); return { state: 'error', status: 'Generative restoration returned no image.', progress: 0 }; }
    }
    const queue = (await api.get('/queue', { timeout: 15000 })).data;
    if ((queue.queue_running || []).some(item => item[1] === id)) {
      job.remote.missingSince = null;
      const live = trackers.get(id)?.state();
      if (job.remote.finalUpscale) return { state: 'running', progress: live?.progress || 0,
        status: live?.progress >= 94 ? 'Saving upscaled photo' : 'AI detail upscaling (RealESRGAN)', indeterminate: !live };
      return { state: 'running', ...(live || { status: 'AI photo and clothing restoration', progress: 0, indeterminate: true }) };
    }
    const position = (queue.queue_pending || []).findIndex(item => item[1] === id);
    if (position >= 0) {
      job.remote.missingSince = null;
      return { state: 'queued', status: 'Queued', queue_position: position + 1, progress: 0, indeterminate: true };
    }
    // One read can fall between queue removal and publication of history.
    if (!job.remote.missingSince) job.remote.missingSince = Date.now();
    if (Date.now() - job.remote.missingSince > 30000) {
      stopTracking(id);
      return { state: 'error', status: 'AI session expired. Generate a new preview.', progress: 0 };
    }
    return { state: 'running', status: 'Preparing AI restoration', progress: 0, indeterminate: true };
  }

  async function download(job) {
    if (!job.remote.output) throw Object.assign(new Error('AI image is not ready'), { status: 409 });
    const result = await api.get('/view', { params: job.remote.output, responseType: 'arraybuffer' });
    if (result.status !== 200) return result;
    let image = result.data;
    if (job.remote.imageSize) {
      const metadata = await sharp(image, { limitInputPixels: 40000000 }).metadata();
      if (metadata.width !== job.remote.canvasSize[0] || metadata.height !== job.remote.canvasSize[1]) {
        if (!job.remote.allowComposition) throw Object.assign(new Error('AI returned unexpected image dimensions. Generate a new preview.'), { status: 422 });
      }
      const content = job.remote.contentSize || job.remote.imageSize;
      if (metadata.width === job.remote.canvasSize[0] && metadata.height === job.remote.canvasSize[1]) image = await sharp(image).extract({ left: 0, top: 0, width: content[0], height: content[1] })
        .resize(job.remote.imageSize[0], job.remote.imageSize[1]).png().toBuffer();
      else image = await sharp(image).resize(Math.max(...job.remote.imageSize), Math.max(...job.remote.imageSize), { fit: 'inside' }).png().toBuffer();
    }
    if (job.settings.ai_model === 'qwen') {
      const finished = await naturalColor(image, { reference: job.remote.allowComposition && !job.remote.finalUpscale ? undefined : job.remote.reference,
        // Color rebuilds faded colors. As original preserves source chroma.
        // A final upscale always references the already approved preview.
        preserveSourceColors: job.remote.finalUpscale || (!job.remote.allowComposition && job.remote.colorMode === 'color' && job.settings.ai_color_mode !== 'color'),
        brightness: job.remote.finalUpscale ? 1 : 1.04,
        warmth: job.remote.finalUpscale || job.remote.colorMode === 'monochrome' ? 0 : (job.settings.ai_warmth || 0) });
      if (!job.remote.allowComposition && !job.remote.finalUpscale && job.remote.reference && (await compareComposition(job.remote.reference, finished)).changed) {
        throw Object.assign(new Error('Qwen appears to have changed the composition. Generate a new preview or choose Klein.'), { status: 422 });
      }
      const bytes = await preserveOutputColor(finished, job.remote.colorMode);
      return { status: 200, data: Readable.from(bytes) };
    }
    return { status: 200, data: Readable.from(await preserveOutputColor(image, job.remote.colorMode)) };
  }

  async function cancel(job) {
    try {
      await api.post(`/api/jobs/${job.remote.promptId}/cancel`, {});
    } catch (error) {
      if (error.response?.status !== 404) throw error;
      // Older servers can dequeue our job safely. Never send a global interrupt:
      // it could stop somebody else's ComfyUI workflow.
      await api.post('/queue', { delete: [job.remote.promptId] });
    }
    job.remote.cancelled = true;
    stopTracking(job.remote.promptId);
  }

  async function cleanup(job) {
    stopTracking(job.remote.promptId);
    try { await api.post('/history', { delete: [job.remote.promptId] }); }
    finally { delete job.remote.reference; }
  }

  return { available, start, upscale: (input, settings) => start(input, settings, 'full', true), status, download, cancel, cleanup };
}

module.exports = { createComfyuiRestoration };
