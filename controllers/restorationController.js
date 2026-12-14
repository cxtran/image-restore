const axios = require('axios');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const FormData = require('form-data');
const sharp = require('sharp');

function createRestorationController(deps = {}) {
  const db = deps.db || require('../db');
  const originals = deps.originals || require('../services/restorationStorage').createOriginals(db, deps.uploads);
  const persistVersion = deps.persistVersion || ((...args) => require('../services/restorationStorage').persistVersion(db, ...args));
  const client = deps.client || axios.create({
    baseURL: process.env.ESRGAN_URL || 'https://restore.photokia.com', timeout: 60000
  });
  const comfy = deps.comfy || require('../utils/comfyuiRestoration').createComfyuiRestoration();
  const uploads = deps.uploads || path.resolve(process.env.UPLOAD_DIR || './uploads');
  const historyRoot = deps.historyRoot || path.join(__dirname, '..', 'data', 'restoration-history');
  const history = require('../utils/restorationHistory').createRestorationHistory(historyRoot);
  const estimates = require('../utils/restorationEstimates').createRestorationEstimates(path.join(historyRoot, 'timings.json'));
  const jobs = new Map();
  const pending = new Map();
  const sessions = require('../utils/restorationSessions').createRestorationSessions(path.join(historyRoot, 'sessions'));
  const ready = sessions.load().then(records => {
    for (const job of records.sort((a, b) => a.created - b.created)) {
      jobs.set(job.id, job);
      if (job.requestKey && job.fingerprint) pending.set(job.requestKey, { fingerprint: job.fingerprint, promise: Promise.resolve(job) });
    }
    for (const job of jobs.values()) {
      if (job.preparationId) job.preparation = jobs.get(job.preparationId);
      if (job.preparationId && !job.preparation && !job.remote) {
        job.finished = true; job.lastStatus = { state: 'error', status: 'Standard cleanup session expired. Generate a new preview.', progress: 0 };
      }
      if (job.parentId && jobs.has(job.parentId) && !job.cancelRequested && !['error', 'cancelled'].includes(job.lastStatus.state)) jobs.get(job.parentId).rendering = Promise.resolve(job);
    }
  });
  const save = job => sessions.save(job).catch(error => console.error('Enhancement session persistence failed:', error.message));
  const bool = value => value === true || value === 'true';
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const filename = name => {
    if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[\\/:\0]/.test(name) || path.basename(name) !== name) {
      throw fail(400, 'Invalid photo filename');
    }
    return path.join(uploads, name);
  };
  function number(value, fallback, min, max, integer = false) {
    const parsed = value === undefined || value === null || value === '' ? fallback : Number(value);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max || (integer && !Number.isInteger(parsed))) {
      throw fail(422, 'Invalid enhancement settings');
    }
    return parsed;
  }
  function owned(req, id = req.body?.jobId || req.params.jobId) {
    const job = jobs.get(id);
    if (!job || job.userId !== req.user.id || job.memorialId !== Number(req.params.id)) {
      throw fail(404, 'Enhancement session expired. Generate a new preview.');
    }
    if (job.maintenanceDeleting) throw fail(409, 'This expired enhancement session is being cleaned up.');
    return job;
  }
  async function source(req, previous) {
    if (previous?.maintenanceDeleting) throw fail(409, 'This expired enhancement session is being cleaned up.');
    if (!Number.isInteger(Number(req.params.id)) || Number(req.params.id) < 1) throw fail(400, 'Invalid image');
    const [[row]] = await db.query('SELECT original_path AS photo, current_path FROM images WHERE id=? AND user_id=?', [Number(req.params.id), req.user.id]);
    if (!row?.photo) throw fail(404, 'Photo not found');
    const originalPath = row.photo;
    const selected = previous?.sourcePhoto || req.body?.source_photo || req.query?.source_photo;
    if (selected && selected !== path.basename(originalPath)) {
      filename(selected);
      const [[version]] = await db.query('SELECT file_path FROM image_versions WHERE image_id=? AND file_path=? LIMIT 1', [Number(req.params.id), `/uploads/${selected}`]);
      if (!version) throw fail(404, 'Source version not found');
      row.photo = version.file_path;
    }
    row.photo = path.basename(row.photo);
    const file = filename(row.photo);
    const stat = await fsp.stat(file);
    if (previous?.maintenanceDeleting) throw fail(409, 'This expired enhancement session is being cleaned up.');
    const stamp = `${row.photo}:${stat.size}:${stat.mtimeMs}:${row.current_path}:${originalPath}`;
    if (previous && previous.sourceStamp !== stamp) throw fail(409, 'The original photo changed. Generate a new preview.');
    return { photo: row.photo, file, stamp, currentPhoto: row.current_path };
  }
  async function options(body, file) {
    const meta = await sharp(await fsp.readFile(file)).metadata();
    const rotated = [5, 6, 7, 8].includes(meta.orientation);
    const width = rotated ? meta.height : meta.width;
    const height = rotated ? meta.width : meta.height;
    const action = body.action || (bool(body.colorize) || require('../utils/restorationIntent').requestsColorization(body.ai_prompt || '') ? 'restore_color' : 'restore');
    if (!['restore', 'restore_color', 'color_only'].includes(action)) throw fail(422, 'Invalid restoration action');
    const colorStrength = number(body.color_strength, 1, 0, 1);
    const backend = body.backend || 'jetson';
    if (!['jetson', 'comfyui'].includes(backend)) throw fail(422, 'Invalid restoration method');
    if (backend === 'comfyui') {
      if(body.references?.length || body.people?.some?.(person=>person.references?.length))throw fail(422,'Reference conditioning and private remote deletion are not verified. Reference photographs are disabled.');
      const generativeMask = await require('../utils/restorationRegions').readMask(body,width,height);
      const persons = require('../utils/restorationRegions').people(body.people);
      const regionPrompt = body.region_prompt || '';
      if(typeof regionPrompt!=='string'||regionPrompt.length>2000||/\0/.test(regionPrompt))throw fail(422,'Selected correction must be 2000 characters or fewer.');
      if(generativeMask&&!regionPrompt.trim())throw fail(422,'Describe the selected correction.');
      const model = body.ai_model === undefined ? 'klein' : body.ai_model;
      if (!['klein', 'qwen'].includes(model)) throw fail(422, 'Invalid AI model');
      const colorMode = body.ai_color_mode;
      if (colorMode !== undefined && !['original', 'color', 'monochrome'].includes(colorMode)) throw fail(422, 'Invalid output color');
      const warmth = number(body.ai_warmth, 0, 0, 3);
      if (body.ai_profile_mode === 'memorial') throw fail(422, 'Choose custom photo details for this image');
      const quality = body.ai_quality === undefined ? 'standard' : body.ai_quality;
      if (!['standard', 'high'].includes(quality)) throw fail(422, 'Invalid AI quality');
      const prompt = body.ai_prompt === undefined ? '' : body.ai_prompt;
      if (typeof prompt !== 'string' || prompt.length > 2000 || /\0/.test(prompt)) throw fail(422, 'Instructions must be 2000 characters or fewer');
      const negativePrompt = body.ai_negative_prompt === undefined ? '' : body.ai_negative_prompt;
      if (typeof negativePrompt !== 'string' || negativePrompt.length > 2000 || /\0/.test(negativePrompt)) throw fail(422, 'Negative prompt must be 2000 characters or fewer');
      const aspectRatio = body.ai_aspect_ratio ?? 'original';
      if (!['original','1:1','4:5','3:4','2:3','4:3','3:2','16:9','9:16'].includes(aspectRatio)) throw fail(422, 'Invalid output aspect ratio');
      const allowComposition = bool(body.ai_allow_composition) || aspectRatio !== 'original';
      if (allowComposition && (generativeMask || persons.length || action === 'color_only')) throw fail(422, 'Pose and framing changes cannot be combined with selected-area edits, person rectangles or Color Only.');
      const outputSize = number(body.ai_output_size, 1536, 1024, 1536, true);
      if (![1024, 1536].includes(outputSize)) throw fail(422, 'Invalid AI output size');
      const seed = number(body.ai_seed, 20261202, 0, Number.MAX_SAFE_INTEGER, true);
      return Object.freeze({ backend, action, people:persons, color_strength: colorStrength, generative_mask:generativeMask, selected_region:generativeMask?await require('../utils/restorationRegions').maskBounds(generativeMask):null, region_prompt:regionPrompt.trim(), repair_feather:number(body.repair_feather,0,0,.02), ai_prompt: prompt.trim(), ai_output_size: outputSize,
        ai_allow_composition: allowComposition, ai_aspect_ratio: aspectRatio,
        ai_negative_prompt: negativePrompt.trim(), ai_use_guidance: body.ai_use_guidance === undefined ? true : bool(body.ai_use_guidance),
        ai_seed: seed, ai_model: model, ai_quality: quality, ai_color_mode: colorMode,
        ai_warmth: model === 'qwen' ? warmth : 0, ai_reduce_wrinkles: body.ai_reduce_wrinkles === undefined ? true : bool(body.ai_reduce_wrinkles),
        ai_ethnic_group: require('../utils/restorationEthnicity').resolveEthnicity(body.ai_ethnic_group),
        ai_profile: require('../utils/restorationProfile').resolveProfile(body),
        process_order: 'generative', format: 'png', save_stages: false,
        _source_width: width, _source_height: height });
    }
    const resize = body.resize_enabled === undefined ? Boolean(body.target_width) : bool(body.resize_enabled);
    const targetWidth = resize ? number(body.target_width, width, 1, 8192, true) : null;
    const targetHeight = resize && body.target_height ? number(body.target_height, height, 1, 8192, true) : null;
    if (resize) {
      const ratio = targetHeight ? Math.min(targetWidth / width, targetHeight / height) : targetWidth / width;
      if (Math.floor(width * ratio) * Math.floor(height * ratio) > 40000000) throw fail(422, 'Requested output exceeds 40 megapixels');
    }
    const face = number(body.face_strength, 0, 0, 1);
    const deblur = number(body.deblur_strength, 0, 0, 1);
    const repairMask = action==='color_only'?null:await require('../utils/restorationRegions').readMask(body,width,height);
    const format = body.format || 'jpg';
    const postFilter = body.post_filter || 'none';
    if (!['jpg', 'png'].includes(format) || !['none', 'unsharp', 'bilateral'].includes(postFilter)) {
      throw fail(422, 'Invalid enhancement settings');
    }
    const colorize = action !== 'restore';
    const upscale = resize && (targetWidth > width || (targetHeight && targetHeight > height));
    const stages = [];
    if (repairMask) stages.push('lama');
    if (deblur > 0) stages.push('deblur');
    if (colorize) stages.push('colorize');
    if (face > 0) stages.push('gfpgan');
    if (upscale) stages.push('esrgan');
    const standard = {
      action, color_strength: colorStrength,
      process_order: stages.join(',') || 'none', scale: upscale ? 4 : 1,
      facefix: face > 0 ? 'gfpgan_full' : 'none', face_strength: face,
      colorize, format, save_stages: bool(body.save_stages), post_filter: postFilter, downsample_factor: 1,
      deblur_strength: deblur, repair_mask: repairMask,
      repair_feather: number(body.repair_feather, 0, 0, 0.02), _source_width: width, _source_height: height,
      cv_enabled: true, cv_auto: bool(body.cv_auto),
      cv_auto_strength: number(body.cv_auto_strength, 0.2, 0, 1),
      cv_shadows: number(body.cv_shadows, 0, -1, 1),
      cv_highlights: number(body.cv_highlights, 0, -1, 1),
      cv_sharpen: number(body.cv_sharpen, 1, 0, 3),
      cv_contrast: number(body.cv_contrast, 1, 0.1, 3),
      cv_saturation: number(body.cv_saturation, 1, 0, 3),
      cv_gamma: number(body.cv_gamma, 1, 0.2, 3),
      cv_denoise_h: number(body.cv_denoise_h, 0, 0, 20),
      ...(targetWidth ? { target_width: targetWidth } : {}),
      ...(targetHeight ? { target_height: targetHeight } : {})
    };
    if (action === 'color_only') Object.assign(standard, { process_order:'colorize', scale:1, facefix:'none', face_strength:0, format:'png', cv_enabled:false, cv_auto:false, cv_sharpen:1, cv_contrast:1, cv_saturation:1, cv_gamma:1, cv_denoise_h:0, cv_shadows:0, cv_highlights:0, repair_mask:null, deblur_strength:0 });
    if (action === 'color_only') { delete standard.target_width; delete standard.target_height; }
    return Object.freeze(standard);
  }
  function response(job) {
    if (job.settings.backend === 'comfyui') {
      return { jobId: job.id, wsUrl: null, original: job.sourcePhoto, mode: job.mode, preview: job.localFile || null };
    }
    const ws = new URL(`/ws/${job.id}`, client.defaults?.baseURL || process.env.ESRGAN_URL || 'https://restore.photokia.com');
    ws.protocol = ws.protocol === 'https:' ? 'wss:' : 'ws:';
    return { jobId: job.id, wsUrl: ws.href, original: job.sourcePhoto, mode: job.mode, preview: job.localFile || null };
  }
  async function start(req, input, settings, mode) {
    // Active sessions are never evicted to make room for a new request.
    if (jobs.size >= 500) await maintenance();
    if (jobs.size >= 500) throw fail(429, 'Too many enhancement sessions. Try again later.');
    let id, remote, preparation;
    if (settings.backend === 'comfyui') {
      if (!await comfy.available()) throw fail(503, 'Generative AI is offline. Use standard restoration.');
      if (settings._standard_settings && mode === 'full') {
        // Prepare from the unchanged memorial source, never upscale the capped preview.
        preparation = await start(req, input, settings._standard_settings, 'full');
        id = `ai-${crypto.randomUUID()}`;
      } else {
        const standard = settings._standard_preview ? owned(req, settings._standard_preview) : null;
        if (standard && (!standard.localFile || standard.cancelRequested)) throw fail(409, 'Generate a new standard preview before using it as AI input');
        const file = standard ? filename(standard.localFile) : input.file;
        ({ id, remote } = await comfy.start({ ...input, file }, settings, mode));
      }
    } else {
      const params = new URLSearchParams(Object.entries(settings).filter(([name]) => name !== 'repair_mask' && !name.startsWith('_')));
      if (mode === 'preview') params.set('preview_max_side', '768');
      else params.set('save_stages', 'false');
      const form = new FormData();
      form.append('file', fs.createReadStream(input.file));
      if (settings.repair_mask) form.append('mask', Buffer.from(settings.repair_mask, 'base64'), { filename: 'mask.png', contentType: 'image/png' });
      const result = await client.post(`/api/restore/?${params}`, form, { headers: form.getHeaders() });
      id = result.data?.job_id;
    }
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id)) throw fail(502, 'Invalid restoration response');
    const job = {
      id, remote, preparation, userId: req.user.id, memorialId: Number(req.params.id), settings, mode,
      sourcePhoto: input.photo, sourceStamp: input.stamp, created: Date.now(),
      lastStatus: { state: 'queued', status: 'Queued', progress: 0 }, committed: false
    };
    jobs.set(id, job);
    await save(job);
    return job;
  }
  async function status(job) {
    if (job.finished) return job.lastStatus;
    if (job.settings.backend === 'comfyui') {
      if (job.preparation && !job.remote) {
        const prepared = await status(job.preparation);
        if (['error', 'cancelled'].includes(prepared.state)) {
          job.finished = true;
          return (job.lastStatus = { ...prepared, status: prepared.state === 'error' ? 'Standard cleanup failed. Generate a new preview.' : 'Cancelled' });
        }
        if (prepared.state !== 'done') return (job.lastStatus = { ...prepared, status: `Standard cleanup: ${prepared.status || 'Processing'}` });
        job.preparationWarnings = prepared.warnings || [];
        job.preparationSeconds = prepared.timings?.processing ?? prepared.timings?.total;
        if (!job.preparing && !job.remote) job.preparing = (async () => {
          const file = await download(job.preparation);
          if (job.cancelRequested) return;
          const result = await comfy.start({ photo: job.sourcePhoto, stamp: job.sourceStamp, file: filename(file) }, job.settings, 'full');
          job.remote = result.remote;
          if (job.cancelRequested) await comfy.cancel(job);
          await cancel(job.preparation);
        })();
        try { await job.preparing; }
        finally { job.preparing = null; }
        if (job.cancelRequested) return { state: 'cancelled', status: 'Cancelled', progress: 0 };
      }
      const state = await comfy.status(job);
      if (job.preparationWarnings?.length) state.warnings = [...job.preparationWarnings, ...(state.warnings || [])];
      if (Number.isFinite(job.preparationSeconds)) state.timings = { ...state.timings, cleanup: job.preparationSeconds };
      job.lastStatus = state;
      if (['done', 'error', 'cancelled'].includes(state.state)) job.finished = true;
      if (state.state === 'done' && !job.timingRecorded) {
        await estimates.record({ ...state, input_size: job.remote?.imageSize, model: job.settings.ai_model, quality: job.settings.ai_quality || 'standard' }).catch(() => {});
        job.timingRecorded = true;
      }
      await save(job);
      return state;
    }
    const result = await client.get(`/api/status/${job.id}`, { timeout: 15000 });
    job.lastStatus = result.data;
    if (['done', 'error', 'cancelled'].includes(result.data.state)) {
      job.finished = true;
      if (result.data.state === 'done') await estimates.record(result.data).catch(() => {});
    }
    return result.data;
  }
  async function cleanupRemote(job) {
    if (job.settings.backend === 'comfyui') return job.remote ? comfy.cleanup(job).catch(() => {}) : undefined;
    await client.delete(`/api/cleanup/${job.id}`, { timeout: 15000 }).catch(() => {});
  }
  async function downloadResult(job) {
    if (job.localFile) return job.localFile;
    const state = await status(job);
    if (state.state !== 'done') throw fail(409, state.error || 'Enhancement is not ready');
    if (job.mode === 'full' && state.preview_max_side != null) throw fail(409, 'A preview cannot be saved as the full-size image');
    const name = `restored-${crypto.randomUUID()}.${job.settings.format}`;
    const file = filename(name);
    let previewFile;
    try {
      const result = job.previewBytes ? { status: 200, data: Readable.from(job.previewBytes) } : job.settings.backend === 'comfyui' ? await comfy.download(job) :
        await client.get(`/api/download/${job.id}?stage=final`, { responseType: 'stream' });
      if (result.status !== 200) throw fail(409, 'Enhancement is not ready');
      await pipeline(result.data, fs.createWriteStream(file, { flags: 'wx' }));
      if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
      if (!job.previewBytes && job.settings.action === 'color_only') {
        job.guidanceBytes = await fsp.readFile(file);
        const sourceBytes = await fsp.readFile(filename(job.sourcePhoto));
        await fsp.writeFile(file, await require('../utils/restorationCompositing').colorOnly(sourceBytes, job.guidanceBytes, job.settings.color_strength));
      } else if (!job.previewBytes && job.settings.action === 'restore' && !(job.settings.backend === 'comfyui' && job.settings.ai_color_mode)) {
        const sourceBytes = await fsp.readFile(filename(job.sourcePhoto));
        if (!await require('../utils/restorationColor').hasColor(sourceBytes)) await fsp.writeFile(file, await sharp(await fsp.readFile(file)).greyscale().toColourspace('srgb').toFormat(job.settings.format === 'png' ? 'png' : 'jpeg').toBuffer());
      }
      if (!job.previewBytes && job.settings.generative_mask) {
        await fsp.writeFile(file, await require('../utils/restorationCompositing').maskedEdit(await fsp.readFile(filename(job.sourcePhoto)), await fsp.readFile(file), Buffer.from(job.settings.generative_mask,'base64'),job.settings.repair_feather));
      }
      const meta = await sharp(await fsp.readFile(file)).metadata();
      if (!meta.width || !meta.height) throw fail(502, 'Invalid enhanced image');
      if (job.mode === 'preview' && (job.settings.action === 'color_only' || job.settings.generative_mask || (job.settings.backend === 'comfyui' && job.settings.ai_quality === 'high'))) {
        const previewName = `restored-${crypto.randomUUID()}.png`;
        previewFile = filename(previewName);
        const small = await sharp(await fsp.readFile(file)).resize(768, 768, { fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true });
        await fsp.writeFile(previewFile, small.data, { flag: 'wx' });
        job.masterFile = name;
        job.localFile = previewName;
        job.outputSize = [small.info.width, small.info.height];
      } else {
        job.localFile = name;
        job.outputSize = [meta.width, meta.height];
      }
      delete job.previewBytes;
      // Preserve requested stage files before cleaning the remote job. Never expose remote paths.
      if (job.settings.save_stages) {
        job.stageFiles ||= {};
        for (const stage of ['lama', 'deblur', 'colorize', 'gfpgan', 'esrgan']) {
          if (!state.stages?.[stage]?.path || job.stageFiles[stage]) continue;
          const stageName = `restoration-stage-${crypto.randomUUID()}.${job.settings.format}`;
          try {
            const output = await client.get(`/api/download/${job.id}?stage=${stage}`, { responseType: 'stream' });
            if (output.status !== 200) throw fail(502, 'Stage download failed');
            await pipeline(output.data, fs.createWriteStream(filename(stageName), { flags: 'wx' }));
            await sharp(await fsp.readFile(filename(stageName))).metadata();
            if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
            job.stageFiles[stage] = stageName;
          } catch (error) {
            await fsp.unlink(filename(stageName)).catch(() => {});
            throw error;
          }
        }
      }
      if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
      await cleanupRemote(job);
      await save(job);
      return job.localFile;
    } catch (error) {
      job.localFile = null;
      job.masterFile = null;
      await fsp.unlink(file).catch(() => {});
      if (previewFile) await fsp.unlink(previewFile).catch(() => {});
      if (error.status === 422) {
        job.finished = true;
        job.lastStatus = { state: 'error', status: error.message, progress: 0 };
        await cleanupRemote(job);
        await save(job);
      }
      throw error;
    }
  }
  async function download(job) {
    if (job.localFile) return job.localFile;
    if (!job.downloading) job.downloading = downloadResult(job);
    try { return await job.downloading; }
    finally { job.downloading = null; }
  }
  async function cancel(job) {
    if (job.committing || job.committed) throw fail(409, 'The full-size image is already being saved');
    if (job.preparation && !job.remote) {
      job.cancelRequested = true;
      await save(job);
      await cancel(job.preparation);
      if (job.preparing) await job.preparing.catch(() => {});
      if (job.remote) await comfy.cancel(job);
      job.finished = true;
      job.lastStatus = { state: 'cancelled', status: 'Cancelled', progress: 0 };
      await cleanupRemote(job);
      return { state: 'cancelling' };
    }
    let state = await status(job);
    if (job.committing || job.committed) throw fail(409, 'The full-size image is already being saved');
    job.cancelRequested = true;
    await save(job);
    if (['queued', 'running'].includes(state.state)) {
      try {
        if (job.settings.backend === 'comfyui') await comfy.cancel(job);
        else await client.post(`/api/cancel/${job.id}`, {});
      }
      catch (error) { if (error.response?.status !== 409) throw error; }
    }
    // Drain safely even if the browser closes. CUDA work stops at a stage boundary.
    if (!job.drain) job.drain = (async () => {
      try {
        for (let attempt = 0; attempt < 600; attempt += 1) {
          state = await status(job);
          if (['done', 'error', 'cancelled'].includes(state.state)) break;
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        if (['done', 'error', 'cancelled'].includes(state.state)) {
          job.finished = true;
          job.lastStatus = { state: 'cancelled', status: 'Cancelled', progress: 0 };
          delete job.previewBytes;
          delete job.guidanceBytes;
          await cleanupRemote(job);
          if (job.localFile && !job.committed) {
            await Promise.allSettled([fsp.unlink(filename(job.localFile)), fsp.unlink(filename(`thumb-${job.localFile}`)), originals.remove(job.localFile)]);
          }
          await Promise.allSettled(Object.values(job.stageFiles || {}).map(name => fsp.unlink(filename(name))));
          if (job.masterFile) { await fsp.unlink(filename(job.masterFile)).catch(() => {}); job.masterFile = null; }
          await save(job);
        }
      } catch (error) { console.error('Enhancement cleanup failed:', error.message); }
    })();
    return { state: 'cancelling' };
  }
  function handler(fn) {
    return async (req, res) => {
      try { await ready; return await fn(req, res); }
      catch (error) {
        const code = error.status || error.response?.status || 500;
        if (code === 429) res.set('Retry-After', '5');
        const message = error.status ? error.message :
          (typeof error.response?.data?.detail === 'string' ? error.response.data.detail : 'Enhancement connection failed. Please retry.');
        return res.status(code >= 400 && code <= 599 ? code : 500).json({ message });
      }
    };
  }
  async function maintenance() {
    await ready;
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const job of jobs.values()) {
      if (job.created >= cutoff || job.downloading || job.committing || (job.finalizing && !job.localFile)) continue;
      if ([...jobs.values()].some(other => other !== job && !other.cancelRequested &&
        (other.created >= cutoff || !other.finished) && (other.settings._standard_preview === job.id || other.preparation?.id === job.id))) continue;
      if (!job.finished) {
        try { await status(job); } catch (_) { continue; }
        if (!job.finished) continue;
      }
      if (!job.committed) {
        const files = [job.localFile, job.masterFile, ...Object.values(job.stageFiles || {})].filter(Boolean);
        for (const file of files) {
          const [[references]] = await db.query("SELECT ((SELECT COUNT(*) FROM images WHERE current_path=CONCAT('/uploads/', ?) OR original_path=CONCAT('/uploads/', ?)) + (SELECT COUNT(*) FROM image_versions WHERE file_path=CONCAT('/uploads/', ?) OR JSON_UNQUOTE(JSON_EXTRACT(operations_json, '$.source_photo'))=?)) AS count", [file, file, file, file]);
          if (!Number(references.count)) await fsp.unlink(filename(file)).catch(() => {});
        }
      } else if (job.masterFile) await fsp.unlink(filename(job.masterFile)).catch(() => {});
      await cleanupRemote(job);
      jobs.delete(job.id); await sessions.remove(job.id);
      if (job.requestKey) pending.delete(job.requestKey);
    }
    // Only application-generated, unreferenced files are eligible. Originals,
    // history archives, current photos and active job inputs are never scanned.
    const protectedFiles = new Set([...jobs.values()].flatMap(job => [job.localFile, job.masterFile, job.sourcePhoto, ...Object.values(job.stageFiles || {})]).filter(Boolean));
    for (const file of await fsp.readdir(uploads)) {
      if (!/^(?:(?:thumb-)?restored-|restoration-stage-)[a-f0-9-]{36}\.(png|jpg|webp)$/.test(file) || protectedFiles.has(file)) continue;
      const stat = await fsp.stat(filename(file)).catch(() => null);
      if (!stat || stat.mtimeMs >= cutoff) continue;
      const photo = file.replace(/^thumb-/, '');
      if (protectedFiles.has(photo)) continue;
      const [[references]] = await db.query("SELECT ((SELECT COUNT(*) FROM images WHERE current_path=CONCAT('/uploads/', ?) OR original_path=CONCAT('/uploads/', ?)) + (SELECT COUNT(*) FROM image_versions WHERE file_path=CONCAT('/uploads/', ?) OR JSON_UNQUOTE(JSON_EXTRACT(operations_json, '$.source_photo'))=?)) AS count", [photo, photo, photo, photo]);
      if (!Number(references.count)) await fsp.unlink(filename(file)).catch(() => {});
    }
    await sessions.sweep(new Set(jobs.keys()), cutoff);
  }
  let maintaining = false;
  const timer = setInterval(() => {
    if (maintaining) return;
    maintaining = true;
    maintenance().catch(error => console.error('Enhancement maintenance failed:', error.message)).finally(() => { maintaining = false; });
  }, 60 * 60 * 1000);
  timer.unref();
  async function controllerCleanupState() {
      await ready;
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      const all = [...jobs.values()];
      const expired = job => job.created < cutoff && job.finished && !job.committing && !job.downloading && !job.rendering && !job.drain &&
        !(job.finalizing && !job.localFile) && !all.some(other => other !== job && (!other.finished || other.created >= cutoff) &&
          (other.parentId === job.id || other.settings?._standard_preview === job.id || other.preparation?.id === job.id));
      return { files: all.flatMap(job => [job.sourcePhoto, job.localFile, job.masterFile, ...Object.values(job.stageFiles || {})]).filter(Boolean),
        sessions: all.map(job => job.id), expiredSessions: all.filter(expired).map(job => job.id) };
  }
  return {
    maintenance,
    cleanupState: controllerCleanupState,
    removeExpiredSession: async id => {
      const state = await controllerCleanupState();
      if (!state.expiredSessions.includes(id)) return false;
      const job = jobs.get(id); if (!job) return false;
      job.maintenanceDeleting = true;
      try { await sessions.remove(id); jobs.delete(id); if (job.requestKey) pending.delete(job.requestKey); return true; }
      catch (error) { job.maintenanceDeleting = false; throw error; }
    },
    session: handler(async (req, res) => {
      const input = await source(req);
      res.set('Cache-Control', 'private, no-store');
      const candidates = [...jobs.values()].filter(job => job.userId === req.user.id && job.memorialId === Number(req.params.id) &&
        (job.settings.backend === 'comfyui' || job.settings.action === 'color_only') && job.mode === 'preview' && !job.cancelRequested && !job.committed &&
        job.sourceStamp === input.stamp && job.created > Date.now() - 24 * 60 * 60 * 1000).sort((a, b) => a.created - b.created);
      if (!candidates.length) return res.json({ session: null });
      const latest = candidates[candidates.length - 1], choices = new Map();
      for (const job of candidates.filter(job => job.batchId === latest.batchId)) {
        if (!job.localFile && ['error', 'cancelled'].includes(job.lastStatus.state)) continue;
        choices.set(job.batchIndex || 0, { jobId: job.id, index: job.batchIndex || 0, preview: job.localFile || null,
          outputSize: job.outputSize, state: job.lastStatus.state, hasMaster: !!job.masterFile });
      }
      if (!choices.size) return res.json({ session: null });
      return res.json({ session: { batchId: latest.batchId, count: latest.batchCount || 1, settings: latest.settings, choices: [...choices.values()] } });
    }),
    master: handler(async (req, res) => {
      const job = owned(req);
      await source(req, job);
      if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
      const file = job.masterFile || job.localFile;
      if (!file) throw fail(409, 'Generate a preview first');
      res.set('Cache-Control', 'private, no-store'); res.type('image/png');
      return res.send(await fsp.readFile(filename(file)));
    }),
    availability: handler(async (req, res) => {
      await source(req);
      res.set('Cache-Control', 'private, no-store');
      return res.json({ generative: await comfy.available(), references:{supported:false,reason:'The installed workflow exposes only source-photo conditioning in this repository. Additional-person reference conditioning and private remote-file deletion are not verified. No reference upload is accepted.'} });
    }),
    savedSettings: handler(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      return res.json(await require('../services/restorationRecipe').savedRecipe(db, req.params.id, req.user.id, req.params.versionNum));
    }),
    start: handler(async (req, res) => {
      const recipes = require('../services/restorationRecipe');
      const saved = req.body.saved_version == null ? null : await recipes.savedRecipe(db, req.params.id, req.user.id, req.body.saved_version);
      const body = saved ? recipes.requestFromRecipe(saved) : req.body || {};
      const input = await source({ ...req, body });
      if (body.source_photo && body.source_photo !== input.photo) throw fail(409, 'The original photo changed. Reopen image enhancement.');
      if (saved?.recipe?.source_sha256 && crypto.createHash('sha256').update(await fsp.readFile(input.file)).digest('hex') !== saved.recipe.source_sha256) throw fail(409, 'The saved source image has changed. Reload settings and choose a new source.');
      let settings = await options(body, input.file);
      if (saved) settings = Object.freeze({ ...settings,
        ...(saved.settings._standard_settings ? { _standard_settings: saved.settings._standard_settings } : {}),
        ...(typeof saved.recipe?.generation?.positive_prompt === 'string' ? { _effective_positive_prompt: saved.recipe.generation.positive_prompt } : {}) });
      if (!saved && req.body.ai_source_job) {
        if (settings.backend !== 'comfyui') throw fail(422, 'Standard preview input requires Generative AI');
        const standard = owned(req, req.body.ai_source_job);
        if (standard.mode !== 'preview' || standard.settings.backend === 'comfyui' ||
            !standard.localFile || standard.cancelRequested || standard.committed) {
          throw fail(409, 'Generate a new standard preview before using it as AI input');
        }
        await source(req, standard);
        settings = Object.freeze({ ...settings, _standard_settings: standard.settings, _standard_preview: standard.id });
      }
      const mode = req.body.mode === 'preview' ? 'preview' : 'full';
      const batchId = typeof req.body.batch_id === 'string' ? req.body.batch_id.slice(0, 80) : null;
      const batchIndex = number(req.body.batch_index, 0, 0, 4, true);
      const batchCount = number(req.body.batch_count, 1, 1, 5, true);
      if (batchIndex >= batchCount) throw fail(422, 'Invalid AI choice');
      if (batchId && settings.backend === 'comfyui') settings = Object.freeze({ ...settings, _batch_id: `${req.user.id}:${req.params.id}:${batchId}`,
        _batch_remaining: bool(req.body.batch_reserve) ? batchCount - batchIndex - 1 : 0 });
      const key = `${req.user.id}:${req.params.id}:${String(req.body.request_key || crypto.randomUUID()).slice(0, 80)}`;
      const fingerprint = JSON.stringify([input.stamp, settings, mode]);
      let entry = pending.get(key);
      if (entry && entry.fingerprint !== fingerprint) throw fail(409, 'Request settings changed. Generate a new preview.');
      if (!entry) {
        entry = { fingerprint, promise: start(req, input, settings, mode) };
        pending.set(key, entry);
        entry.promise.catch(() => pending.delete(key));
        setTimeout(() => pending.delete(key), 24 * 60 * 60 * 1000).unref();
      }
      const job = await entry.promise;
      Object.assign(job, { requestKey: key, fingerprint, batchId: batchId || job.id, batchIndex, batchCount });
      await save(job);
      return res.json(response(job));
    }),
    status: handler(async (req, res) => {
      const job = owned(req), state = await status(job);
      await estimates.ready;
      return res.json({ ...state, estimate: estimates.estimate(job, state) });
    }),
    suggestMask: handler(async (req, res) => {
      const input = await source(req);
      if (req.body.source_photo !== input.photo) throw fail(409, 'The original photo changed. Reopen image enhancement.');
      const sensitivity = number(req.body.sensitivity, 0.5, 0, 1);
      const form = new FormData(); form.append('file', fs.createReadStream(input.file));
      const result = await client.post(`/api/suggest-mask?sensitivity=${sensitivity}`, form, { headers: form.getHeaders() });
      await source(req, { sourceStamp: input.stamp, sourcePhoto: input.photo });
      return res.json({ mask: result.data.mask, candidates: result.data.candidates, source: input.photo });
    }),
    history: handler(async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      const input = await source(req);
      const original = await originals.find?.(input.photo);
      let originalId;
      if (original?.path) {
        const preserved = await history.prepare(req.user.id, req.params.id, original.path, original.isOriginal ? 'Original' : 'Earliest available');
        await preserved.publish();
        if (original.isOriginal) originalId = preserved.entry.id;
      }
      await (await history.prepare(req.user.id, req.params.id, filename(path.basename(input.currentPhoto)), 'Current photo')).publish();
      const entries = await history.list(req.user.id, req.params.id);
      await source(req, { sourceStamp: input.stamp, sourcePhoto: input.photo });
      const offset = number(req.query?.offset, 0, 0, 1000000, true);
      return res.json({ photo: input.photo, hasMore: entries.length > offset + 50,
        entries: entries.slice(offset, offset + 50).map(({ id, created, label }) => ({ id, created, label: id === originalId ? 'Original' : label })) });
    }),
    historyImage: handler(async (req, res) => {
      await source(req);
      const entry = await history.get(req.user.id, req.params.id, req.params.versionId);
      if (!entry) throw fail(404, 'Restoration version not found');
      const bytes = await fsp.readFile(entry.file), meta = await sharp(bytes).metadata();
      res.set('Cache-Control', 'private, no-store');
      if (['png', 'jpeg', 'webp'].includes(meta.format)) { res.type(meta.format); return res.send(bytes); }
      res.type('png'); return res.send(await sharp(bytes).rotate().png().toBuffer());
    }),
    restoreVersion: handler(async (req, res) => {
      const input = await source(req);
      const entry = await history.get(req.user.id, req.params.id, req.body.versionId);
      if (!entry) throw fail(404, 'Restoration version not found');
      let bytes = await fsp.readFile(entry.file), meta = await sharp(bytes).metadata();
      if ((meta.orientation && meta.orientation !== 1) || !['png', 'jpeg'].includes(meta.format)) {
        bytes = await sharp(bytes).rotate().toFormat(meta.format === 'jpeg' ? 'jpeg' : 'png').toBuffer();
        meta = await sharp(bytes).metadata();
      }
      const currentFile = filename(path.basename(input.currentPhoto));
      const currentHash = crypto.createHash('sha256').update(await fsp.readFile(currentFile)).digest('hex');
      const targetHash = crypto.createHash('sha256').update(bytes).digest('hex');
      if (currentHash === targetHash) return res.json({ photo: path.basename(input.currentPhoto), message: 'Earlier version restored' });
      if (req.body.source_photo !== input.photo) {
        throw fail(409, 'The original photo changed. Reopen image enhancement.');
      }
      const name = `restored-${crypto.randomUUID()}.${meta.format === 'png' ? 'png' : 'jpg'}`;
      let changed = false;
      try {
        await fsp.writeFile(filename(name), bytes, { flag: 'wx' });
        const before = await history.prepare(req.user.id, req.params.id, currentFile, 'Before history restore');
        await before.publish();
        await originals.preserve(name, null, input.photo);
        await sharp(bytes).resize(324, 432, { fit: 'cover' }).toFormat(meta.format === 'png' ? 'png' : 'jpeg').toFile(filename(`thumb-${name}`));
        const [result] = await persistVersion(name, Number(req.params.id), req.user.id, input.photo, { history_restore: req.body.versionId }, input.currentPhoto);
        if (result.affectedRows !== 1) throw fail(409, 'The original photo changed. Reload history.');
        changed = true;
        try {
          const [[references]] = await db.query("SELECT ((SELECT COUNT(*) FROM images WHERE current_path=CONCAT('/uploads/', ?) OR original_path=CONCAT('/uploads/', ?)) + (SELECT COUNT(*) FROM image_versions WHERE file_path=CONCAT('/uploads/', ?) OR JSON_UNQUOTE(JSON_EXTRACT(operations_json, '$.source_photo'))=?)) AS count", [input.photo, input.photo, input.photo, input.photo]);
          if (Number(references.count) === 0) await Promise.allSettled([fsp.unlink(input.file), fsp.unlink(filename(`thumb-${input.photo}`)), originals.remove(input.photo)]);
        } catch (error) { console.error('History restore cleanup failed:', error.message); }
        return res.json({ photo: name, message: 'Earlier version restored' });
      } finally {
        if (!changed) await Promise.allSettled([fsp.unlink(filename(name)), fsp.unlink(filename(`thumb-${name}`)), originals.remove(name)]);
      }
    }),
    stage: handler(async (req, res) => {
      const job = owned(req);
      const name = job.stageFiles?.[req.params.stage];
      if (!name || job.cancelRequested) throw fail(404, 'Stage image not available');
      return res.download(filename(name), `${req.params.stage}-${job.mode}.${job.settings.format}`);
    }),
    cancel: handler(async (req, res) => res.status(202).json(await cancel(owned(req)))),
    finalize: handler(async (req, res) => {
      const job = owned(req);
      if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
      if (job.finalizing) return res.json(await job.finalizing);
      job.finalizing = (async () => {
        const file = await download(job);
        return { ...response(job), preview: file, outputSize: job.outputSize,
          stages: Object.keys(job.stageFiles || {}), timings: job.lastStatus.timings || {}, warnings: job.lastStatus.warnings || [] };
      })();
      try { return res.json(await job.finalizing); }
      catch (error) { job.finalizing = null; throw error; }
    }),
    colorStrength: handler(async (req, res) => {
      const previous = owned(req);
      if (previous.settings.action !== 'color_only' || previous.mode !== 'preview' || previous.cancelRequested || !previous.guidanceBytes) throw fail(409, 'Generate a Color Only preview first.');
      const input = await source(req, previous);
      const strength = number(req.body.color_strength, 1, 0, 1);
      const id = `ai-${crypto.randomUUID()}`;
      const name = `restored-${crypto.randomUUID()}.png`, smallName = `restored-${crypto.randomUUID()}.png`;
      const sourceBytes = await fsp.readFile(input.file);
      let bytes = await require('../utils/restorationCompositing').colorOnly(sourceBytes, previous.guidanceBytes, strength);
      if(previous.settings.generative_mask) bytes = await require('../utils/restorationCompositing').maskedEdit(sourceBytes,bytes,Buffer.from(previous.settings.generative_mask,'base64'),previous.settings.repair_feather);
      const small = await sharp(bytes).resize(768,768,{fit:'inside',withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
      await fsp.writeFile(filename(name), bytes, {flag:'wx'});
      await fsp.writeFile(filename(smallName), small.data, {flag:'wx'});
      const job = { id, userId:req.user.id, memorialId:Number(req.params.id), settings:Object.freeze({...previous.settings,color_strength:strength}),
        mode:'preview', sourcePhoto:input.photo, sourceStamp:input.stamp, created:Date.now(), finished:true, committed:false,
        localFile:smallName, masterFile:name, outputSize:[small.info.width,small.info.height], guidanceBytes:previous.guidanceBytes,
        batchId:crypto.randomUUID(), batchIndex:0, batchCount:1, lastStatus:{state:'done',status:'Color adjusted without generation',progress:100} };
      jobs.set(id,job); await save(job);
      return res.json({...response(job),outputSize:job.outputSize});
    }),
    render: handler(async (req, res) => {
      const preview = owned(req);
      if (preview.mode !== 'preview' || !preview.localFile || preview.cancelRequested) throw fail(409, 'Generate a preview before saving');
      const input = await source(req, preview);
      if (preview.maintenanceDeleting) throw fail(409, 'This expired enhancement session is being cleaned up.');
      if (preview.rendering) {
        const previousPromise = preview.rendering;
        const previous = await previousPromise;
        try {
          const previousState = (await status(previous)).state;
          if (previous.cancelRequested && ['queued', 'running'].includes(previousState)) throw fail(409, 'Previous render is still stopping. Try again shortly.');
          if ((previous.cancelRequested || ['error', 'cancelled'].includes(previousState)) && preview.rendering === previousPromise) preview.rendering = null;
        } catch (error) {
          if (error.response?.status === 404 && preview.rendering === previousPromise) preview.rendering = null;
          else throw error;
        }
      }
      if (!preview.rendering) preview.rendering = preview.settings.backend === 'comfyui' || preview.settings.action === 'color_only' ? (async () => {
        // Klein retains its reviewed pixels with conventional enlargement.
        // Qwen uses a dedicated upscaler, never a second diffusion pass.
        const highQuality = preview.settings.ai_quality === 'high' || preview.settings.action === 'color_only' || !!preview.settings.generative_mask;
        if (highQuality && !preview.masterFile) throw fail(409, 'Generate a new high-quality preview.');
        const aiUpscale = !highQuality && preview.settings.ai_model === 'qwen';
        const bytes = highQuality ? await fsp.readFile(filename(preview.masterFile)) : aiUpscale ? null : await sharp(await fsp.readFile(filename(preview.localFile)))
          .resize(preview.settings.ai_output_size, preview.settings.ai_output_size, { fit: 'inside' }).png().toBuffer();
        const result = aiUpscale ? await comfy.upscale({ file: filename(preview.localFile) }, preview.settings) : { id: `ai-${crypto.randomUUID()}` };
        const job = {
          ...result, parentId: preview.id, userId: req.user.id, memorialId: Number(req.params.id),
          settings: preview.settings, generation: preview.generation || preview.remote?.generation,
          batchId: preview.batchId, batchCount: preview.batchCount, batchIndex: preview.batchIndex,
          mode: 'full', sourcePhoto: input.photo, sourceStamp: input.stamp,
          created: Date.now(), finished: !aiUpscale, committed: false,
          ...(!aiUpscale ? { previewBytes: bytes } : {}),
          lastStatus: aiUpscale ? { state: 'queued', status: 'Queued', progress: 0 } :
            { state: 'done', status: 'Ready', progress: 100, warnings: preview.lastStatus.warnings || [] }
        };
        jobs.set(job.id, job);
        await save(job);
        return job;
      })() : start(req, input, preview.settings, 'full');
      try { return res.json(response(await preview.rendering)); }
      catch (error) { preview.rendering = null; throw error; }
    }),
    commit: handler(async (req, res) => {
      const job = owned(req);
      const keepPreview = job.mode === 'preview' && job.settings.backend === 'comfyui' && req.body.keep_preview === true;
      if (job.mode !== 'full' && !keepPreview) throw fail(409, 'A preview cannot be saved as the full-size image');
      if (job.committed) {
        if (job.historyPending) { await job.historyPending.publish(); job.historyPending = null; }
        return res.json({ message: 'Restore applied', photo: job.localFile });
      }
      if (job.cancelRequested) throw fail(409, 'Enhancement was cancelled');
      if (job.committing) throw fail(409, 'The full-size image is already being saved');
      if (job.settings.backend === 'comfyui' && !job.localFile) throw fail(409, 'Review the final AI image before applying');
      job.committing = true;
      try {
        const input = await source(req, job);
        const name = await download(job);
        const file = filename(name);
        const meta = await sharp(await fsp.readFile(file)).metadata();
        await originals.preserve(name, null, input.photo);
        const thumbWidth = Math.max(1, parseInt(process.env.THUMB_WIDTH || '324', 10) || 324);
        const thumbHeight = Math.max(1, parseInt(process.env.THUMB_HEIGHT || '432', 10) || 432);
        await sharp(await fsp.readFile(file)).resize(thumbWidth, thumbHeight, { fit: 'cover' })
          .toFormat(job.settings.format === 'png' ? 'png' : 'jpeg', { quality: 80 }).toFile(filename(`thumb-${name}`));
        await (await history.prepare(job.userId, job.memorialId, input.file, 'Before enhancement')).publish();
        job.historyPending = await history.prepare(job.userId, job.memorialId, file, keepPreview ? 'Enhanced (AI preview)' : 'Enhanced');
        const savedSettings = await require('../services/restorationRecipe').recipeForSave(job, input, [meta.width, meta.height], keepPreview, jobs.get(job.parentId));
        const [result] = await persistVersion(name, job.memorialId, job.userId, input.photo, savedSettings, input.currentPhoto);
        if (result.affectedRows !== 1) throw fail(409, 'The original photo changed. Generate a new preview.');
        job.committed = true;
        await save(job);
        await job.historyPending.publish(); job.historyPending = null;
        try {
          const [[references]] = await db.query("SELECT ((SELECT COUNT(*) FROM images WHERE current_path=CONCAT('/uploads/', ?) OR original_path=CONCAT('/uploads/', ?)) + (SELECT COUNT(*) FROM image_versions WHERE file_path=CONCAT('/uploads/', ?) OR JSON_UNQUOTE(JSON_EXTRACT(operations_json, '$.source_photo'))=?)) AS count", [input.photo, input.photo, input.photo, input.photo]);
          if (Number(references.count) === 0) {
            await Promise.allSettled([fsp.unlink(input.file), fsp.unlink(filename(`thumb-${input.photo}`)), originals.remove(input.photo)]);
          }
        } catch (error) { console.error('Old enhancement photo cleanup failed:', error.message); }
        return res.json({ message: 'Restore applied', photo: name });
      } finally {
        if (!job.committed && job.historyPending) { await job.historyPending.discard(); job.historyPending = null; }
        job.committing = false;
      }
    })
  };
}

module.exports = createRestorationController();
module.exports.createRestorationController = createRestorationController;
