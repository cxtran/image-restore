const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');
const sharp = require('sharp');
const { buildGenerationWorkflow } = require('../utils/generationWorkflow');
const generationModels = require('../public/generation-models');

function createGenerationController(deps = {}) {
  const db = deps.db || require('../db');
  const api = deps.client || require('axios').create({ baseURL: process.env.COMFYUI_URL || 'https://comfyui.photokia.com', timeout: 30000, maxContentLength: 50 * 1024 * 1024 });
  const uploads = deps.uploads || path.resolve('./uploads');
  const ownedImages = deps.ownedImages || require('../services/ownedImage').createOwnedImages(db, uploads);
  const inFlight = new Map();
  const trackers = new Map();
  const makeTracker = deps.trackProgress || (!deps.client ? id => require('../utils/comfyuiProgress').trackProgress(api.defaults.baseURL, id) : null);
  function trackerFor(id) {
    if (makeTracker && !trackers.has(id)) trackers.set(id, makeTracker(id));
    return trackers.get(id);
  }
  function stopTracking(id) { trackers.get(id)?.close(); trackers.delete(id); }
  const fail = (status, message) => Object.assign(new Error(message), { status });
  let availableModels = null, modelCacheUntil = 0;
  const wrap = fn => async (req, res) => {
    try { return await fn(req, res); }
    catch (error) { return res.status(error.status || 503).json({ message: error.status ? error.message : 'Image generation service is unavailable. Please try again.' }); }
  };
  const config = row => typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
  const response = row => ({ id: row.id, state: row.state === 'saved' && !row.image_id ? 'deleted' : row.state, ...config(row), image_id: row.image_id ? Number(row.image_id) : null,
    path: row.image_id ? `/uploads/generated-${row.id}.png` : null,
    thumbnail_path: row.image_id ? `/uploads/thumb-generated-${row.id}.png` : null,
    error: row.error || '', created_at: row.created_at,
    progress: row.state === 'saved' ? 100 : row.progress ?? null,
    status: row.status || (row.state === 'saved' ? 'Saved to library' : row.state === 'failed' ? 'Generation failed' : row.state === 'cancelled' ? 'Cancelled' : 'Queued'),
    queue_position: row.queue_position ?? null });
  async function get(id, userId) {
    const [rows] = await db.query('SELECT * FROM image_generations WHERE id = ? AND user_id = ?', [id, userId]);
    if (!rows[0]) throw fail(404, 'Generated image not found');
    return rows[0];
  }
  async function saveResult(row, output) {
    const download = await api.get('/view', { params: { filename: output.filename, subfolder: output.subfolder || '', type: output.type || 'output' }, responseType: 'arraybuffer' });
    const bytes = await sharp(Buffer.from(download.data), { limitInputPixels: 40000000 }).rotate().png().toBuffer();
    const name = `generated-${row.id}.png`, relative = `/uploads/${name}`;
    await fs.mkdir(uploads, { recursive: true });
    await fs.writeFile(path.join(uploads, name), bytes);
    await sharp(bytes).resize(400, 400, { fit: 'inside', withoutEnlargement: true }).png().toFile(path.join(uploads, `thumb-${name}`));
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      const [[locked]] = await conn.query('SELECT image_id, state FROM image_generations WHERE id = ? AND user_id = ? FOR UPDATE', [row.id, row.user_id]);
      if (!locked) throw fail(404, 'Generated image not found');
      if (locked.state === 'cancelled') {
        await conn.rollback();
        await Promise.allSettled([fs.unlink(path.join(uploads,name)),fs.unlink(path.join(uploads,`thumb-${name}`))]);
        return;
      }
      if (!locked.image_id) {
        const settings = config(row);
        const [insert] = await conn.query('INSERT INTO images (user_id, original_name, caption, original_path, current_path, icon_path) VALUES (?, ?, ?, ?, ?, ?)',
          [row.user_id, settings.prompt.slice(0, 100), settings.prompt, relative, relative, `/uploads/thumb-${name}`]);
        await conn.query('INSERT INTO image_versions (image_id, version_num, file_path, operations_json) VALUES (?, 1, ?, ?)',
          [insert.insertId, relative, JSON.stringify({ generation: settings })]);
        await conn.query("UPDATE image_generations SET image_id = ?, state = 'saved', error = NULL WHERE id = ? AND user_id = ?", [insert.insertId, row.id, row.user_id]);
      }
      await conn.commit();
    } catch (error) { await conn.rollback(); throw error; }
    finally { conn.release(); }
  }
  async function refresh(row) {
    if (row.state !== 'queued') { stopTracking(row.id); return row; }
    const tracker = trackerFor(row.id);
    const history = (await api.get(`/history/${row.id}`)).data[row.id];
    if (history?.status?.status_str === 'error') {
      await db.query("UPDATE image_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ?", ['Generation failed. Please try a new generation.', row.id, row.user_id]);
    } else {
      const output = history?.outputs?.['19']?.images?.[0];
      if (output) await saveResult(row, output);
      else if (history?.status?.completed) {
        await db.query("UPDATE image_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ?", ['Generation completed without an image.', row.id, row.user_id]);
      } else if (Date.now() - new Date(row.created_at).getTime() > 24 * 60 * 60 * 1000) {
        await db.query("UPDATE image_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ?", ['Generation expired. Please generate again.', row.id, row.user_id]);
      } else if (!history) {
        const queue = (await api.get('/queue')).data;
        const running = (queue.queue_running || []).some(item => item[1] === row.id);
        const position = (queue.queue_pending || []).findIndex(item => item[1] === row.id);
        const live = tracker?.state();
        if (running) {
          row.progress = live?.progress ?? null;
          row.status = (live?.status || 'Generating image…').replace('restored photo', 'generated image').replace('photo and instructions', 'prompt');
        } else if (position >= 0) {
          row.queue_position = position + 1; row.status = `Queued · position ${position + 1}`;
        } else if (Date.now() - new Date(row.created_at).getTime() > 120000) {
          await db.query("UPDATE image_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ?", ['The AI service did not retain this job. Please generate again.', row.id, row.user_id]);
        }
      }
    }
    const updated = await get(row.id, row.user_id);
    if (updated.state !== 'queued') stopTracking(row.id);
    return { ...updated, ...(updated.state === 'queued' ? { progress: row.progress, status: row.status, queue_position: row.queue_position } : {}) };
  }
  function refreshOnce(row) {
    if (!inFlight.has(row.id)) inFlight.set(row.id, refresh(row).finally(() => inFlight.delete(row.id)));
    return inFlight.get(row.id);
  }
  // Persist completed images even when the creator closes the page. Durable
  // job IDs also let this worker pick up unfinished work after an app restart.
  if (!deps.db) {
    let working = false;
    const worker = setInterval(async () => {
      if (working) return;
      working = true;
      try {
        const [rows] = await db.query("SELECT * FROM image_generations WHERE state = 'queued' ORDER BY created_at ASC LIMIT 20");
        for (const row of rows) await refreshOnce(row).catch(() => {});
      } catch (_) { /* Startup migration or temporary database/service outage. */ }
      finally { working = false; }
    }, 5000);
    worker.unref();
  }
  const controller = {
    models: wrap(async (_req, res) => {
      if (availableModels && Date.now() < modelCacheUntil) return res.json(availableModels);
      const graphs = generationModels.map(model => ({ model, graph: buildGenerationWorkflow({ prompt: 'Model check', model: model.id, width: 512, height: 512, seed: 1 }, 'check') }));
      const fileFields = ['unet_name', 'ckpt_name', 'clip_name', 'clip_name1', 'clip_name2', 'vae_name', 'lora_name'];
      const loaders = [...new Set(graphs.flatMap(({ graph }) => Object.values(graph).filter(node => fileFields.some(field => field in node.inputs)).map(node => node.class_type)))];
      const inventory = new Map(await Promise.all(loaders.map(async loader => [loader, (await api.get(`/object_info/${loader}`)).data[loader]])));
      availableModels = graphs.filter(({ graph }) => Object.values(graph).every(node => fileFields.every(field => !(field in node.inputs) || inventory.get(node.class_type)?.input?.required?.[field]?.[0]?.includes(node.inputs[field]))))
        .map(({ model }) => ({ id: model.id, name: model.name, group: model.group, description: model.description }));
      modelCacheUntil = Date.now() + 60000;
      return res.json(availableModels);
    }),
    list: wrap(async (req, res) => {
      const [rows] = await db.query("SELECT * FROM image_generations WHERE user_id = ? AND (state <> 'saved' OR image_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM images i WHERE i.id = image_generations.image_id AND i.deleted_at IS NOT NULL) ORDER BY created_at DESC LIMIT 100", [req.user.id]);
      return res.json(rows.map(response));
    }),
    start: wrap(async (req, res) => {
      const prompt = String(req.body?.prompt || '').trim();
      if (req.body?.negative_prompt != null && typeof req.body.negative_prompt !== 'string') throw fail(400, 'Negative prompt must be text.');
      const negative_prompt = (req.body?.negative_prompt || '').trim();
      if (negative_prompt.length > 2000) throw fail(400, 'Negative prompt must be 2,000 characters or fewer.');
      const requestKey = String(req.body?.request_key || '');
      const ratio = String(req.body?.aspect_ratio || '1:1');
      const model = String(req.body?.model || 'klein');
      const definition = generationModels.find(item => item.id === model);
      const referenceId = req.body?.reference_image_id == null ? null : Number(req.body.reference_image_id);
      if (referenceId !== null && (!Number.isSafeInteger(referenceId) || referenceId < 1)) throw fail(400, 'Choose a valid reference photo.');
      if (!definition) throw fail(400, 'Choose a supported image generation model.');
      const batchId = String(req.body?.batch_id || requestKey);
      const batchIndex = Number(req.body?.batch_index ?? 0);
      const sizes = model === 'qwen' && referenceId === null ? definition.sizes : definition.family === 'sd15' ? { '1:1': [512, 512], '4:3': [640, 480], '3:4': [480, 640], '16:9': [768, 432], '9:16': [432, 768] } :
        { '1:1': [1024, 1024], '4:3': [1152, 864], '3:4': [864, 1152], '16:9': [1280, 720], '9:16': [720, 1280] };
      if (!prompt || prompt.length > 2000 || !Object.hasOwn(sizes, ratio) || !/^[a-f0-9-]{36}$/i.test(requestKey)) throw fail(400, 'Enter a prompt (up to 2000 characters) and choose a supported aspect ratio.');
      if (!/^[a-f0-9-]{36}$/i.test(batchId) || !Number.isInteger(batchIndex) || batchIndex < 0 || batchIndex > 3) throw fail(400, 'Invalid generation group.');
      const [existing] = await db.query('SELECT * FROM image_generations WHERE user_id = ? AND request_key = ?', [req.user.id, requestKey]);
      if (existing[0]) return res.json(response(existing[0]));
      const [[pending]] = await db.query("SELECT COUNT(*) AS count FROM image_generations WHERE user_id = ? AND state = 'queued' AND created_at > NOW() - INTERVAL 1 DAY", [req.user.id]);
      if (Number(pending.count) >= 4) throw fail(429, 'Wait for your current images to finish before generating more.');
      const id = crypto.randomUUID(), [width, height] = sizes[ratio];
      const settings = { prompt, negative_prompt, aspect_ratio: ratio, width, height, seed: crypto.randomInt(0, 2147483647), model, batch_id: batchId, batch_index: batchIndex };
      if (model === 'qwen') settings.sampling_profile = referenceId === null ? 'qwen-balanced-20' : 'qwen-edit-lightning-4';
      let referenceImage;
      if (referenceId !== null) {
        const source = await ownedImages.get(req.user.id, referenceId, 'original');
        const bytes = await sharp(source.bytes, { limitInputPixels: 40000000 }).rotate().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
        const form = new (require('form-data'))();
        form.append('image', bytes, { filename: `generation-reference-${id}.png`, contentType: 'image/png' });
        form.append('overwrite', 'false');
        const uploaded = (await api.post('/upload/image', form, { headers: form.getHeaders() })).data;
        if (typeof uploaded?.name !== 'string' || !uploaded.name || /[\\/\0]/.test(uploaded.name) || uploaded.subfolder) throw fail(502, 'The AI service could not accept the reference photo.');
        referenceImage = uploaded.name;
        settings.reference_image_id = referenceId;
        settings.reference_path = `/uploads/${source.name}`;
      }
      try {
        await db.query("INSERT INTO image_generations (id, user_id, request_key, state, config_json) VALUES (?, ?, ?, 'queued', ?)", [id, req.user.id, requestKey, JSON.stringify(settings)]);
      } catch (error) {
        if (error.code !== 'ER_DUP_ENTRY') throw error;
        const [rows] = await db.query('SELECT * FROM image_generations WHERE user_id = ? AND request_key = ?', [req.user.id, requestKey]);
        return res.json(response(rows[0]));
      }
      try {
        await trackerFor(id)?.ready;
        await api.post('/prompt', { prompt: buildGenerationWorkflow({ ...settings, referenceImage }, id), prompt_id: id, client_id: id });
      } catch (error) {
        if (error.response?.status >= 400 && error.response.status < 500 && error.response.status !== 408 && error.response.status !== 429) {
          await db.query("UPDATE image_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ?", [`The AI service rejected this generation. Check that ${model === 'qwen' && referenceImage ? 'Qwen Image Edit' : definition.name} and its required files are installed.`, id, req.user.id]);
          stopTracking(id);
        }
        // An ambiguous response may follow an accepted job. Poll the same ID.
      }
      return res.status(202).json(response(await get(id, req.user.id)));
    }),
    cancel: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id);
      if (row.state !== 'queued') throw fail(409, 'Only waiting jobs can be cancelled.');
      const queue = (await api.get('/queue')).data;
      if ((queue.queue_running || []).some(item => item[1] === row.id)) throw fail(409, 'This image is already processing. Only waiting jobs can be cancelled.');
      if (!(queue.queue_pending || []).some(item => item[1] === row.id)) throw fail(409, 'This image is no longer waiting. Refresh its status before trying again.');
      await api.post('/queue', { delete:[row.id] });
      const after = (await api.get('/queue')).data;
      if ((after.queue_running || []).some(item => item[1] === row.id)) throw fail(409, 'This image started processing before cancellation.');
      await db.query("UPDATE image_generations SET state = 'cancelled', error = NULL WHERE id = ? AND user_id = ? AND state = 'queued'", [row.id, req.user.id]);
      stopTracking(row.id);
      return res.json(response(await get(row.id, req.user.id)));
    }),
    retry: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id);
      if (!['failed','cancelled'].includes(row.state)) throw fail(409, 'Only failed or cancelled images can be retried.');
      return controller.start({ ...req, body:{ ...config(row), request_key:crypto.randomUUID(), batch_id:crypto.randomUUID(), batch_index:0 } }, res);
    }),
    status: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id);
      return res.json(response(await refreshOnce(row)));
    })
  };
  return controller;
}
module.exports = { createGenerationController };
