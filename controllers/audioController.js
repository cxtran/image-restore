const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');
const { createWriteStream } = require('fs');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { definitions, languages, keys, installedAudioModels, buildAudioWorkflow } = require('../utils/audioWorkflow');
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const fail = (status, message) => Object.assign(new Error(message), { status });
const config = row => typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
const active = row => ['pending', 'queued'].includes(row.state);
function validate(body = {}) {
  const brief = require('../utils/audioBrief').readBrief(body), prompt = brief.prompt;
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const lyrics = typeof body.lyrics === 'string' ? body.lyrics.trim() : '';
  const model = definitions.find(item => item.kinds.includes(body.kind));
  const musical = model?.id === 'ace-step-1.5';
  const bpm = musical ? brief.fields.tempo_mode === 'auto' ? brief.suggestion.bpm : Number(body.bpm ?? 120) : 120;
  const language = body.kind === 'song' ? body.language || 'en' : 'unknown', key = musical ? brief.fields.key_mode === 'auto' ? brief.suggestion.key : body.key || 'C major' : 'C major';
  if (body.duration_mode !== undefined && !['manual', 'auto'].includes(body.duration_mode)) throw fail(400, 'Choose manual or auto length.');
  const auto = body.duration_mode === 'auto';
  if (auto && body.kind !== 'song') throw fail(400, 'Auto length is available for songs with lyrics.');
  const seconds = auto ? require('../public/audio-duration').estimate(lyrics, bpm, language) : Number(body.seconds);
  if (auto && seconds > model.max_seconds) throw fail(422, `These lyrics need approximately ${seconds} seconds, above the 600-second limit. Shorten the lyrics or split them into separate songs.`);
  if (!prompt || prompt.length > (brief.suggestion ? 5000 : 2000) || title.length > 120 || lyrics.length > 6000 || !uuid(body.request_key)) throw fail(400, 'Enter song content and style (up to 2,000 characters each), a title under 120 characters, and lyrics under 6,000 characters.');
  if (!model || !Number.isInteger(seconds) || seconds < (model.id === 'ace-step-1.5' ? 10 : 1) || seconds > model.max_seconds) throw fail(400, 'Choose a valid audio type and duration: music 10–600 seconds; sound 1–47 seconds.');
  if (body.kind === 'song' && !lyrics) throw fail(400, 'Add your lyrics, or choose Instrumental.');
  if (!Number.isInteger(bpm) || bpm < 40 || bpm > 240 || !languages.includes(language) || !keys.includes(key)) throw fail(400, 'Choose a tempo from 40–240 BPM, a supported language, and a musical key.');
  if(body.voice_reference_id && (body.kind!=='song'||!uuid(body.voice_reference_id)))throw fail(400,'Choose a saved voice reference for Song mode.');
  return { title: title || (brief.fields.content || prompt).slice(0, 80), prompt, ...brief.fields, lyrics: body.kind === 'song' ? lyrics : '', kind: body.kind, model: model.id, seconds, bpm, language, key, ...(auto ? {duration_mode:'auto'} : {}), ...require('../utils/vocalStyle').validateVocalStyle(body), ...(body.voice_reference_id?{voice_reference_id:body.voice_reference_id}:{}) };
}
function createAudioController(deps = {}) {
  const db = deps.db || require('../db');
  const api = deps.client || require('axios').create({ baseURL: process.env.AUDIO_COMFYUI_URL || process.env.COMFYUI_URL || 'https://comfyui.photokia.com', timeout: 30000 });
  const directory = path.resolve(deps.directory || './data/generated-audio');
  const busy = new Map();
  const voices=deps.voices||require('../services/voiceReferences').createVoiceReferences({db});
  let inventory, inventoryExpiry = 0;
  const wrap = fn => async (req, res) => {
    try { return await fn(req, res); }
    catch (error) { if (!res.headersSent) return res.status(error.status || 503).json({ message: error.status ? error.message : 'Audio service is temporarily unavailable. Please try again.' }); }
  };
  const response = row => ({ id: row.id, state: row.state, ...config(row), created_at: row.created_at, submitted_at: row.submitted_at || null, checked_at: row.checked_at || null, phase: row.phase || (row.state === 'pending' ? 'preparing' : 'unconfirmed'), error: row.error || '',
    status: row.status || (row.state === 'saved' ? 'Ready to play' : row.state === 'failed' ? 'Generation failed' : row.state === 'pending' ? 'Preparing your request…' : 'Waiting for the AI server…'),
    path: row.state === 'saved' ? `/api/audio/${row.id}/file` : null, download: row.state === 'saved' ? `/api/audio/${row.id}/download` : null });
  async function owned(id, user) {
    if (!uuid(id)) throw fail(404, 'Audio not found');
    const [[row]] = await db.query("SELECT * FROM audio_generations WHERE id = ? AND user_id = ? AND state <> 'deleted'", [id, user]);
    if (!row) throw fail(404, 'Audio not found');
    return row;
  }
  async function models() {
    if (inventory && Date.now() < inventoryExpiry) return inventory;
    const types = ['UNETLoader','DualCLIPLoader','VAELoader','CheckpointLoaderSimple','CLIPLoader','CLIPTextEncode','TextEncodeAceStepAudio1.5','EmptyAceStep1.5LatentAudio','ConditioningZeroOut','ModelSamplingAuraFlow','KSampler','VAEDecodeAudio','SaveAudioMP3','ConditioningStableAudio','EmptyLatentAudio'];
    const entries = await Promise.all(types.map(async type => [type, (await api.get(`/object_info/${type}`)).data[type]]));
    inventory = installedAudioModels(Object.fromEntries(entries)); inventoryExpiry = Date.now() + 60000; return inventory;
  }
  async function failed(row, message) {
    await db.query("UPDATE audio_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state IN ('pending','queued')", [message, row.id, row.user_id]);
    return owned(row.id, row.user_id);
  }
  async function download(output, row) {
    if (!output || typeof output.filename !== 'string' || !/^[a-z0-9._-]+\.mp3$/i.test(output.filename) || !output.filename.startsWith(`studio-${row.id}_`) || output.type !== 'output' ||
      output.subfolder !== 'audio') throw fail(502, 'The AI server returned an invalid audio file.');
    await fs.mkdir(directory, { recursive: true });
    const temporary = path.join(directory, `${row.id}.${crypto.randomUUID()}.tmp`), target = path.join(directory, `${row.id}.mp3`);
    try {
      const result = await api.get('/view', { params: { filename: output.filename, subfolder: output.subfolder, type: 'output' }, responseType: 'stream', timeout: 120000 });
      let length = 0;
      const limit = new Transform({ transform(chunk, _encoding, callback) { length += chunk.length; callback(length > 32 * 1024 * 1024 ? fail(502, 'The generated audio file is too large.') : null, chunk); } });
      await pipeline(Buffer.isBuffer(result.data) ? Readable.from([result.data]) : result.data, limit, createWriteStream(temporary, { flags: 'wx' }));
      const handle = await fs.open(temporary, 'r');
      try {
        const head = Buffer.alloc(3); await handle.read(head, 0, 3, 0);
        if (length < 128 || !(head.toString('ascii') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))) throw fail(502, 'The AI server did not produce a valid MP3.');
      } finally { await handle.close(); }
      await fs.rename(temporary, target);
    } finally { await fs.unlink(temporary).catch(() => {}); }
  }
  async function refresh(row) {
    if (!active(row)) return row;
    if (row.state === 'pending') {
      // Reserve before sending. A lost response or process restart must never generate twice.
      const [claim] = await db.query("UPDATE audio_generations SET state = 'queued', submitted_at = CURRENT_TIMESTAMP WHERE id = ? AND state = 'pending'", [row.id]);
      if (!claim.affectedRows) return owned(row.id, row.user_id);
      try {
        const settings=config(row);
        const referenceAudio=settings.voice_reference_id?await voices.sendToComfy(settings.voice_reference_id,row.user_id,row.id,api):undefined;
        const result = await api.post('/prompt', { prompt_id: row.id, client_id: row.id, prompt: buildAudioWorkflow({...settings,referenceAudio}, row.id) });
        if (result.data.prompt_id !== row.id) return failed(row, 'The AI server did not retain this request ID. Check its ComfyUI version before starting another generation.');
      } catch (error) {
        if(error.status) return failed(row,error.message);
        if (error.response?.status >= 400 && error.response.status < 500 && ![408,429].includes(error.response.status)) return failed(row, 'The AI server rejected this workflow. Refresh the model connection and try again.');
        // Reconcile the exact ID through history/queue; no automatic submission retry.
      }
      return owned(row.id, row.user_id);
    }
    const history = (await api.get(`/history/${row.id}`)).data[row.id];
    if (history?.status?.status_str === 'error') {
      const memory = /outofmemory|out of memory/i.test(JSON.stringify(history.status.messages || []));
      return failed(row, memory ? 'The AI server ran out of GPU memory. Try a shorter duration after other jobs finish.' : 'The AI model could not finish this audio. Reuse the settings to try a new generation.');
    }
    const output = history?.outputs?.['10']?.audio?.[0];
    if (output) {
      try { await download(output, row); }
      catch (error) { if (error.status) return failed(row, error.message); throw error; }
      await db.query("UPDATE audio_generations SET state = 'saved', error = NULL WHERE id = ? AND user_id = ? AND state = 'queued'", [row.id, row.user_id]);
      return owned(row.id, row.user_id);
    }
    if (history?.status?.completed) return failed(row, 'The AI server finished without an audio file. Reuse settings to try again.');
    const queue = (await api.get('/queue')).data;
    const checked_at = new Date().toISOString();
    if ((queue.queue_running || []).some(item => item[1] === row.id)) return { ...row, phase: 'running', checked_at, status: 'Creating audio on the AI server…' };
    const position = (queue.queue_pending || []).findIndex(item => item[1] === row.id);
    if (position >= 0) return { ...row, phase: 'queued', checked_at, status: `Queued · position ${position + 1}` };
    if (Date.now() - new Date(row.submitted_at || row.created_at).getTime() > 120000) return failed(row, 'The AI server no longer has this request. It was not automatically resubmitted. Reuse settings to start again.');
    return row;
  }
  function refreshOnce(row) {
    if (!busy.has(row.id)) busy.set(row.id, refresh(row).finally(() => busy.delete(row.id)));
    return busy.get(row.id);
  }
  const worker = !deps.db && setInterval(async () => {
    try {
      const [rows] = await db.query("SELECT * FROM audio_generations WHERE state IN ('pending','queued') ORDER BY created_at LIMIT 20");
      await Promise.allSettled(rows.map(refreshOnce));
    } catch (_) { /* Retry read/recovery after a temporary service outage. */ }
  }, 5000);
  worker?.unref?.();
  const serve = async (row, res, attachment) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const file = path.join(directory, `${row.id}.mp3`);
    try { await fs.access(file); } catch (_) { throw fail(404, 'Audio file is unavailable.'); }
    const onError = error => { if (error && !res.headersSent) res.status(404).json({ message: 'Audio file is unavailable.' }); };
    if (attachment) return res.download(file, `${config(row).title.replace(/[^\p{L}\p{N} _-]/gu,'').slice(0,80) || 'audio'}.mp3`, onError);
    res.type('audio/mpeg'); return res.sendFile(file, onError);
  };
  return {
    models: wrap(async (_req, res) => res.json({ models: await models(), languages, keys })),
    list: wrap(async (req, res) => {
      const [rows] = await db.query("SELECT * FROM audio_generations WHERE user_id = ? AND state <> 'deleted' ORDER BY created_at DESC LIMIT 100", [req.user.id]);
      const updated = await Promise.allSettled(rows.map(row => active(row) ? refreshOnce(row) : row));
      return res.json(updated.map((result, index) => response(result.status === 'fulfilled' ? result.value : rows[index])));
    }),
    start: wrap(async (req, res) => {
      const settings = validate(req.body), user = req.user.id;
      const [[prior]] = await db.query('SELECT * FROM audio_generations WHERE user_id = ? AND request_key = ?', [user, req.body.request_key]);
      if (prior) {
        const previous = config(prior);
        if (prior.state === 'deleted' || Object.keys(settings).some(key => JSON.stringify(settings[key]) !== JSON.stringify(previous[key]))) throw fail(409, 'This request already exists with different settings. Start a new generation.');
        return res.json(response(prior));
      }
      if (!(await models()).some(model => model.id === settings.model)) throw fail(503, 'The required audio model is not available on the AI server. Refresh the model connection.');
      if(settings.voice_reference_id){
        await voices.owned(settings.voice_reference_id,user);
        for(const name of ['LoadAudio','VAEEncodeAudio','ReferenceTimbreAudio'])if(!(await api.get(`/object_info/${name}`)).data[name])throw fail(503,'Voice-reference nodes are not available on the AI server.');
      }
      const id = crypto.randomUUID(); settings.seed = crypto.randomInt(0, 2147483647);
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [user]);
        const [[duplicate]] = await connection.query('SELECT * FROM audio_generations WHERE user_id = ? AND request_key = ?', [user, req.body.request_key]);
        if (duplicate) {
          await connection.commit();
          const previous = config(duplicate);
          if (duplicate.state === 'deleted' || Object.keys(settings).some(key => key !== 'seed' && JSON.stringify(settings[key]) !== JSON.stringify(previous[key]))) throw fail(409, 'This request already exists with different settings. Start a new generation.');
          return res.json(response(duplicate));
        }
        const [[count]] = await connection.query("SELECT COUNT(*) AS count FROM audio_generations WHERE user_id = ? AND state IN ('pending','queued')", [user]);
        if (Number(count.count)) throw fail(429, 'Wait for your current audio to finish before starting another.');
        const [[quota]] = await connection.query('SELECT COUNT(*) AS count FROM audio_generations WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)', [user]);
        if (Number(quota.count) >= 20) throw fail(429, 'You have reached 20 audio requests this hour. Try again later.');
        await connection.query("INSERT INTO audio_generations (id, user_id, request_key, state, config_json) VALUES (?, ?, ?, 'pending', ?)", [id, user, req.body.request_key, JSON.stringify(settings)]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
      return res.status(202).json(response(await refreshOnce(await owned(id, user))));
    }),
    file: wrap(async (req, res) => { const row = await owned(req.params.id, req.user.id); if (row.state !== 'saved') throw fail(404, 'Audio is not ready'); return serve(row, res, false); }),
    download: wrap(async (req, res) => { const row = await owned(req.params.id, req.user.id); if (row.state !== 'saved') throw fail(404, 'Audio is not ready'); return serve(row, res, true); }),
    share: wrap(async (req, res) => {
      const row = await owned(req.params.id, req.user.id); if (row.state !== 'saved') throw fail(409, 'Wait for the audio to finish.');
      // Public capability only becomes available when its owner chooses slideshow use.
      if (!row.share_token) {
        await db.query("UPDATE audio_generations SET share_token = ? WHERE id = ? AND user_id = ? AND share_token IS NULL", [crypto.randomBytes(32).toString('hex'), row.id, req.user.id]);
      }
      const shared = await owned(row.id, req.user.id);
      return res.json({ name: config(row).title, audio_id: row.id, url: `/api/audio/listen/${shared.share_token}` });
    }),
    publicFile: wrap(async (req, res) => {
      if (!/^[a-f0-9]{64}$/.test(req.params.token || '')) throw fail(404, 'Audio not found');
      const [[row]] = await db.query("SELECT * FROM audio_generations WHERE share_token = ? AND state = 'saved'", [req.params.token]);
      if (!row) throw fail(404, 'Audio not found');
      return serve(row, res, false);
    }),
    remove: wrap(async (req, res) => {
      const row = await owned(req.params.id, req.user.id); if (active(row)) throw fail(409, 'Wait for this audio to finish before deleting it.');
      await fs.unlink(path.join(directory, `${row.id}.mp3`)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      await db.query("UPDATE audio_generations SET state = 'deleted', share_token = NULL WHERE id = ? AND user_id = ?", [row.id, req.user.id]);
      return res.json({ message: 'Audio deleted. Any slideshow using this track will no longer play it.' });
    })
  };
}
module.exports = { createAudioController, validate };
