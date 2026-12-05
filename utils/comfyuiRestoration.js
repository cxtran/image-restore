const { compareComposition } = require('./restorationComposition');
const axios = require('axios');
const crypto = require('crypto');
const fs = require('fs/promises');
const FormData = require('form-data');
const sharp = require('sharp');
const { Readable } = require('stream');
const { buildWorkflow, defaultPrompt } = require('./comfyuiWorkflow');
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

  async function prepareInput(source, qwen, side, highQuality = false) {
    const normalized = await sharp(source, { limitInputPixels: 40000000 })
      .rotate().resize(side, side, { fit: 'inside', withoutEnlargement: qwen && !highQuality }).png().toBuffer({ resolveWithObject: true });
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
    return { normalized, canvasWidth, canvasHeight, contentSize, uploaded: uploaded.name, sourceHasColor: await hasColor(normalized.data) };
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
    const source = await fs.readFile(input.file);
    const sourceMeta = finalUpscale ? await sharp(source).metadata() : null;
    const side = finalUpscale ? Math.max(sourceMeta.width, sourceMeta.height) : highQuality ? settings.ai_output_size : mode === 'preview' ? 768 : settings.ai_output_size;
    const key = crypto.createHash('sha256').update(source).update(`:${qwen}:${side}:${highQuality}`).digest('hex');
    const prepare = () => prepareInput(source, qwen, side, highQuality);
    let prepared = await inputs.get(key, prepare);
    const { normalized, canvasWidth, canvasHeight, contentSize } = prepared;
    const colorMode = settings.action && settings.action !== 'restore' ? 'colorize' : await resolveColorMode(normalized.data, settings.action === 'restore' ? '' : settings.ai_prompt, prepared.sourceHasColor);
    const frameGuard = 'Edit the entire original photograph in place. Preserve the full uncropped photograph, including its existing paper border and margins. Keep every person, head, foot, object and background feature at the same pixel position and scale. Keep the original camera framing and spacing. Do not zoom, crop, straighten, recompose or remove the photograph border. Restoration must stay inside the original frame.';
    const restorationPrompt = settings.action === 'color_only' ? 'Add only plausible neutral photographic color to this exact photograph. Do not restore, redraw, retouch or change any face, fabric, texture, luminance detail or position. Preserve the exact full frame.' : defaultPrompt;
    const basePrompt = qwen ? `${frameGuard}\n\n${restorationPrompt}\n\n${frameGuard}` : restorationPrompt;
    const colorInstruction = colorMode === 'colorize' ? 'Restore the photograph AND add natural photographic color in the same pass. Repair damage and improve clarity while keeping the same people and full composition. Match the original photographic brightness and tonal detail. Use neutral daylight white balance, believable restrained colors and natural skin tones. Keep neutral objects neutral. Avoid sepia, amber or orange casts, warm vintage filters, cinematic grading, underexposure and crushed shadows. Preserve the original lighting and natural complexion; do not lighten skin.' :
      colorMode === 'monochrome' ? 'Restore this photograph in black and white. Keep the entire restored output monochrome. Do not add color.' :
        'Restore this color photograph while preserving its existing colors and natural skin tones. Keep the output in color; do not convert it to black and white.';
    const selectedRegion=settings.selected_region?{x:settings.selected_region.x*contentSize[0]/canvasWidth,y:settings.selected_region.y*contentSize[1]/canvasHeight,width:settings.selected_region.width*contentSize[0]/canvasWidth,height:settings.selected_region.height*contentSize[1]/canvasHeight}:null;
    const regionInstruction = settings.generative_mask ? `Edit only the region at normalized canvas coordinates (0 is left/top, 1 is right/bottom): ${JSON.stringify(selectedRegion)}. Selected correction requested by the owner: ${settings.region_prompt}. Keep the full frame and align all details to the source. The application will retain source pixels outside the selection.` : '';
    const personInstructions=require('./restorationRegions').personInstructions(settings.people,{x:contentSize[0]/canvasWidth,y:contentSize[1]/canvasHeight});
    const prompt = `${basePrompt}\n\n${settings.ai_prompt ? `Additional instructions: ${settings.ai_prompt}\n\n` : ''}${settings.action === 'color_only' ? 'Use restrained, natural colors and neutral white balance. Do not add an orange or sepia cast.' : colorInstruction}\n\n${regionInstruction}\n\n${personInstructions}`;
    const graph = finalUpscale ? {
      '1': { class_type: 'LoadImage', inputs: { image: prepared.uploaded } },
      '3': { class_type: 'UpscaleModelLoader', inputs: { model_name: 'RealESRGAN_x2.pth' } },
      '18': { class_type: 'ImageUpscaleWithModel', inputs: { upscale_model: ['3', 0], image: ['1', 0] } },
      '19': { class_type: 'SaveImage', inputs: { images: ['18', 0] } }
    } : buildWorkflow(prepared.uploaded, {
      prompt, model: settings.ai_model || 'klein', seed: settings.ai_seed, megapixels: normalized.info.width * normalized.info.height / 1000000
    });
    // Reference and sampling must share this canvas. Qwen's preview cap is
    // applied after decoding, not by shrinking only its output latent.
    if (!finalUpscale) graph['2'] = { class_type: 'ImageScale', inputs: { image: ['1', 0], upscale_method: 'lanczos',
      width: canvasWidth, height: canvasHeight, crop: 'disabled' } };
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
    const outputScale = finalUpscale ? settings.ai_output_size / Math.max(normalized.info.width, normalized.info.height) : 1;
    return { id, remote: { promptId: id, uploaded: prepared.uploaded, started: Date.now(), colorMode,
      ...(finalUpscale ? { finalUpscale: true } : {}),
      imageSize: [normalized.info.width, normalized.info.height], canvasSize: [canvasWidth, canvasHeight], contentSize,
      ...(finalUpscale ? {
        imageSize: [Math.max(1, Math.round(normalized.info.width * outputScale)), Math.max(1, Math.round(normalized.info.height * outputScale))],
        canvasSize: [canvasWidth * 2, canvasHeight * 2], contentSize: contentSize.map(value => value * 2)
      } : {}),
      ...(qwen ? { reference: normalized.data } : {}) } };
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
        throw Object.assign(new Error('AI returned unexpected image dimensions. Generate a new preview.'), { status: 422 });
      }
      const content = job.remote.contentSize || job.remote.imageSize;
      image = await sharp(image).extract({ left: 0, top: 0, width: content[0], height: content[1] })
        .resize(job.remote.imageSize[0], job.remote.imageSize[1]).png().toBuffer();
    }
    if (job.settings.ai_model === 'qwen' && !job.remote.finalUpscale) {
      const finished = await naturalColor(image, { colorize: job.remote.colorMode === 'colorize', reference: job.remote.reference });
      if (job.remote.reference && (await compareComposition(job.remote.reference, finished)).changed) {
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
