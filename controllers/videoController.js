const {GenerationCancelled,throwIfCancelled,createComfyCancellation}=require('../utils/generationCancellation');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs/promises');
const { createWriteStream } = require('fs');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { videoModels, buildVideoWorkflow, installedVideoModels, sizes, videoDimensions, videoOutputDimensions, planVideoSegments, videoDurations, workflowVersion,videoWorkflowVariants } = require('../utils/videoWorkflow');
const { createVideoMedia, prepareVideoReference } = require('../utils/videoMedia');
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const fail = (status, message) => Object.assign(new Error(message), { status });

function createVideoController(deps = {}) {
  const db = deps.db || require('../db');
  const api = deps.client || require('axios').create({ baseURL: process.env.COMFYUI_URL || 'https://comfyui.photokia.com', timeout: 30000 });
  const directory = path.resolve(deps.directory || './data/generated-videos');
  const media = deps.media || createVideoMedia();
  const ownedImages = deps.ownedImages || require('../services/ownedImage').createOwnedImages(db, path.resolve('./uploads'));
  const controlReferences=deps.controlReferences||require('../services/videoControlReferences').createVideoControlReferences();
  const pending = new Map(), trackers = new Map(),controls=new Map(),cancellations=new Map(),comfyCancel=deps.canceller||createComfyCancellation(api);
  let inventory = null, inventoryExpiry = 0;
  const config = row => typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
  const response = row => {
    const { segments, ...settings } = config(row);
    const completed = segments?.filter(segment => segment.state === 'done').length || 0;
    return { id: row.id, state: row.state, ...settings, native_fps:settings.fps,fps:settings.output_fps||settings.fps,frames:settings.output_fps?Math.round(settings.seconds*settings.output_fps):settings.frames,request_key: row.request_key, created_at: row.created_at, error: row.error || '',
      segment_count: segments?.length || 1, current_segment: Math.min(completed + 1, segments?.length || 1), completed_segments: completed,
      can_resume: ['failed','cancelled'].includes(row.state) && completed > 0 && !!segments?.length,
      can_retry_export:['failed','cancelled'].includes(row.state)&&!!segments?.length&&completed===segments.length,
      progress: row.state === 'saved' ? 100 : row.progress ?? (segments?.length ? Math.min(96, completed / segments.length * 95) : null),
      status: row.state==='cancelling'?'Cancelling generation…':row.state==='cancelled'?'Generation cancelled.':row.status || (row.state === 'saved' ? 'Saved' : segments?.length && completed === segments.length ? 'Joining sections…' : segments?.length ? `Section ${completed + 1} of ${segments.length} · Queued` : 'Queued'),
      path: row.state === 'saved' ? `/api/videos/${row.id}/file` : null, download: row.state === 'saved' ? `/api/videos/${row.id}/download` : null };
  };
  const wrap = fn => async (req, res) => {
    try { return await fn(req, res); }
    catch (error) { if (!res.headersSent) return res.status(error.status || 503).json({ message: error.status ? error.message : 'Video service is temporarily unavailable. Please try again.' }); }
  };
  async function get(id, userId) {
    if (!uuid(id)) throw fail(404, 'Video not found');
    const [[row]] = await db.query("SELECT * FROM video_generations WHERE id = ? AND user_id = ? AND state <> 'deleted'", [id, userId]);
    if (!row) throw fail(404, 'Video not found');
    return row;
  }
  function tracker(id) {
    if (!trackers.has(id)) {
      if (deps.trackProgress) trackers.set(id, deps.trackProgress(id));
      else if (!deps.client) trackers.set(id, require('../utils/comfyuiProgress').trackProgress(api.defaults.baseURL, id, undefined, { ttlMs: 60 * 60 * 1000 }));
    }
    return trackers.get(id);
  }
  function stop(id) { trackers.get(id)?.close(); trackers.delete(id); }
  async function models() {
    if (inventory && Date.now() < inventoryExpiry) return inventory;
    const types=[...new Set(videoModels.filter(model=>!model.retired).flatMap(model=>videoWorkflowVariants(model).flatMap(variant=>Object.values(buildVideoWorkflow({model:model.id,prompt:'Inventory check',width:512,height:288,frames:33,seed:1,...variant},'inventory')).map(node=>node.class_type))))];
    const entries = await Promise.all(types.map(async type => [type, (await api.get(`/object_info/${type}`)).data[type]]));
    const installed = installedVideoModels(Object.fromEntries(entries));
    inventory = installed.map(model => {
      const continuation = model.continuation_model||(model.mode === 'text' ? 'wan21-photo' : model.id);
      return { ...model, max_segment_seconds: model.max_segment_seconds||5, max_seconds: !model.single_segment&&installed.some(item => item.id === continuation) ? 60 : model.max_segment_seconds||5, continuation_model: continuation };
    });
    inventoryExpiry = Date.now() + 60000; return inventory;
  }
  const signalFor=row=>controls.get(row.id)?.signal;
  async function guard(row){throwIfCancelled(signalFor(row));const current=await get(row.id,row.user_id);if(current.state!=='queued')throw new GenerationCancelled();}
  async function settleCancellation(row){
    if(cancellations.has(row.id))return cancellations.get(row.id);
    const task=(async()=>{const connection=await db.getConnection();let locked=false;try{
      const [[lock]]=await connection.query('SELECT GET_LOCK(?, 0) AS acquired',[`video:${row.id}`]);locked=Number(lock.acquired)===1;if(!locked)return;
      row=await get(row.id,row.user_id);if(row.state!=='cancelling')return;
      const settings=config(row),ids=settings.segments?.length?settings.segments.filter(segment=>segment.state==='submitted').map(segment=>segment.id):[row.id];
      for(const id of ids){if(!await comfyCancel.cancel(id))return;stop(id);}
      await db.query("UPDATE video_generations SET state = 'cancelled', error = NULL WHERE id = ? AND user_id = ? AND state = 'cancelling'",[row.id,row.user_id]);stop(row.id);
    }finally{if(locked)await connection.query('SELECT RELEASE_LOCK(?)',[`video:${row.id}`]).catch(()=>{});connection.release();}})().finally(()=>cancellations.delete(row.id));cancellations.set(row.id,task);return task;
  }
  async function downloadVideo(output, destination,signal) {
    if (typeof output.filename !== 'string' || !/^[a-z0-9._-]+\.mp4$/i.test(output.filename) || (output.type && output.type !== 'output')) throw Object.assign(new Error('Invalid video output'), { invalidOutput: true });
    await fs.mkdir(path.dirname(destination), { recursive: true });
    const temporary = `${destination}.${crypto.randomUUID()}.tmp`;
    try {
      const download = await api.get('/view', { params: { filename: output.filename, subfolder: output.subfolder || '', type: 'output' }, responseType: 'stream', timeout: 300000,signal });
      let total = 0;
      const limit = new Transform({ transform(chunk, _encoding, callback) { total += chunk.length; callback(total > 512 * 1024 * 1024 ? Object.assign(new Error('Video exceeds storage limit'), { invalidOutput: true }) : null, chunk); } });
      await pipeline(Buffer.isBuffer(download.data) ? Readable.from([download.data]) : download.data, limit, createWriteStream(temporary, { flags: 'wx' }),{signal});
      const handle = await fs.open(temporary, 'r');
      try { const head = Buffer.alloc(12); await handle.read(head, 0, 12, 0); if (head.toString('ascii', 4, 8) !== 'ftyp') throw Object.assign(new Error('Invalid MP4 output'), { invalidOutput: true }); }
      finally { await handle.close(); }
      await fs.rename(temporary, destination);
    } finally { await fs.unlink(temporary).catch(() => {}); }
  }
  async function save(row, output) {
    await guard(row);await downloadVideo(output, path.join(directory, `${row.id}.mp4`),signalFor(row));await guard(row);
    await db.query("UPDATE video_generations SET state = 'saved', error = NULL WHERE id = ? AND user_id = ? AND state = 'queued'", [row.id, row.user_id]);
  }
  function workDirectory(id) {
    const target = path.resolve(directory, `${id}.parts`);
    if (!uuid(id) || path.dirname(target) !== directory) throw new Error('Invalid video workspace');
    return target;
  }
  const partFile = (id, index) => path.join(workDirectory(id), `${index}.mp4`);
  async function persist(row, settings) {
    await db.query("UPDATE video_generations SET config_json = ? WHERE id = ? AND user_id = ? AND state = 'queued'", [JSON.stringify(settings), row.id, row.user_id]);
  }
  async function failJob(row, message) {
    await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'", [message, row.id, row.user_id]);
    for (const segment of config(row).segments || []) stop(segment.id);
    if (!config(row).segments?.some(segment => segment.state === 'done')) await fs.rm(workDirectory(row.id), { recursive: true, force: true });
    return get(row.id, row.user_id);
  }
  async function uploadReference(bytes, filename) {
    const form = new (require('form-data'))();
    form.append('image', bytes, { filename, contentType: filename.endsWith('.mp4')?'video/mp4':'image/png' }); form.append('overwrite', 'false');
    const uploaded = (await api.post('/upload/image', form, { headers: form.getHeaders() })).data;
    if (typeof uploaded?.name !== 'string' || !uploaded.name || /[\\/\0]/.test(uploaded.name) || uploaded.subfolder) throw Object.assign(new Error('Invalid reference upload'), { invalidReference: true });
    return uploaded.name;
  }
  function outputVideo(history) {
    const output = history?.outputs?.['19'];
    return [...(output?.images || []), ...(output?.videos || []), ...(output?.gifs || [])].find(item => /\.mp4$/i.test(item.filename || ''));
  }
  function sectionStatus(settings, segment, progress, message) {
    const done = settings.segments.filter(item => item.state === 'done').reduce((total, item) => total + item.frames, 0);
    const total = settings.segments.reduce((sum, item) => sum + item.frames, 0);
    return { progress: Math.min(95, 95 * (done + segment.frames * Math.max(0, Math.min(100, progress || 0)) / 100) / total),
      status: `Section ${segment.index + 1} of ${settings.segments.length} · ${message}` };
  }
  async function refreshSegmented(row) {
    await guard(row);
    const settings = structuredClone(config(row));
    if (Date.now() - (settings.started_at || new Date(row.created_at).getTime()) > 24 * 60 * 60 * 1000) return failJob(row, 'Video generation expired. Retry the unfinished section.');
    const segment = settings.segments.find(item => item.state !== 'done');
    if (!segment) {
      await media.ensureAvailable();
      const files = [];
      for (const item of settings.segments) {
        const file = partFile(row.id, item.index);
        try { await fs.access(file); } catch (_) { await downloadVideo(item.output, file,signalFor(row)); }
        files.push(file);
      }
      const temporary = path.join(workDirectory(row.id), `final-${crypto.randomUUID()}.mp4`);
      try {
        await guard(row);
        try{await media.assemble(files,settings,temporary,{signal:signalFor(row)});}
        catch(error){if(error.code==='GENERATION_CANCELLED')throw error;(deps.logger||console).error('[video-export]',{job_id:row.id,code:error.code||'EXPORT_FAILED',message:error.message});return failJob(row,'The generated sections are saved, but final export failed. Retry export; no new AI generation is needed.');}
        await guard(row);
        await fs.rename(temporary, path.join(directory, `${row.id}.mp4`));
        const [published]=await db.query("UPDATE video_generations SET state = 'saved', error = NULL WHERE id = ? AND user_id = ? AND state = 'queued'", [row.id, row.user_id]);if(published.affectedRows===0)throw new GenerationCancelled();
        await fs.rm(workDirectory(row.id), { recursive: true, force: true });
      } finally { await fs.unlink(temporary).catch(() => {}); }
      return get(row.id, row.user_id);
    }
    if (segment.state === 'pending') {
      if (!segment.input && (segment.index || settings.reference_image_id)) {
        let bytes;
        if (segment.index) {
          const previous = settings.segments[segment.index - 1];
          const file = partFile(row.id, previous.index);
          try { await fs.access(file); } catch (_) { await downloadVideo(previous.output, file,signalFor(row)); }
          // Assembly blends against the previous section's last overlap frames.
          // Starting at its final frame would advance motion by that overlap,
          // blending different instants and causing a jump/ghost at each join.
          // Respect the planned trim even if the model returned extra frames.
          bytes = settings.workflow_version>=5
            ? await media.frameAt(file,previous.frames-settings.transition_frames-1,previous.actual)
            : await media.lastFrame(file, previous.actual);
        } else {
          const source = await ownedImages.get(row.user_id, settings.reference_image_id, 'original');
          bytes = await prepareVideoReference(source.bytes, settings.render_width, settings.render_height);
        }
        try { segment.input = await uploadReference(bytes, `video-${row.id}-section-${segment.index}.png`); }
        catch (error) {
          if (segment.index && !error.invalidReference) throw error;
          return failJob(row, `The starting frame for section ${segment.index + 1} could not be sent to the AI server. Please retry.`);
        }
      }
      if(settings.end_image_id&&!segment.end_input){
        const end=await ownedImages.get(row.user_id,settings.end_image_id,'original');
        segment.end_input=await uploadReference(await prepareVideoReference(end.bytes,settings.render_width,settings.render_height),`video-${row.id}-end.png`);
      }
      if(settings.control_reference_id&&!segment.control_input){
        const guide=await controlReferences.get(row.user_id,settings.control_reference_id),file=path.join(workDirectory(row.id),'guide.mp4');
        await fs.mkdir(workDirectory(row.id),{recursive:true});
        try{await media.prepareControl(guide.file,file,{width:settings.render_width,height:settings.render_height,fps:settings.fps,frames:segment.frames},{signal:signalFor(row)});segment.control_input=await uploadReference(await fs.readFile(file),`video-${row.id}-guide.mp4`);}
        finally{await fs.unlink(file).catch(()=>{});}
      }
      await guard(row);segment.state = 'submitted'; segment.submitted_at = Date.now();
      await persist(row, settings); // Reserve this exact child job before any network submission.
      const scenePrompt=settings.generation_prompt||settings.prompt;
      const prompt = segment.index ? `${scenePrompt}\n\nContinue the same unbroken shot from the supplied ${settings.workflow_version>=5?'overlap-boundary':'final'} frame. Preserve the subject, lighting, colors, composition, camera direction and ongoing motion. Do not restart the scene or fade in.` : scenePrompt;
      await tracker(segment.id)?.ready;await guard(row);
      try {
        await api.post('/prompt', { prompt: buildVideoWorkflow({ ...settings, model: segment.model, prompt, width: settings.render_width, height: settings.render_height,
          frames: segment.frames, seed: settings.seed, referenceImage: segment.input,endImage:segment.end_input,controlVideo:segment.control_input }, segment.id), prompt_id: segment.id, client_id: segment.id });
      } catch (error) {
        if (error.response?.status >= 400 && error.response.status < 500 && ![408, 429].includes(error.response.status)) return failJob(row, `The AI server rejected section ${segment.index + 1}. Check model availability and retry this section.`);
        // A lost response may follow an accepted job. Never submit a new child ID blindly.
      }
      await guard(row);return { ...await get(row.id, row.user_id), ...sectionStatus(settings, segment, 0, 'Queued') };
    }
    const history = (await api.get(`/history/${segment.id}`)).data[segment.id];
    if (history?.status?.status_str === 'error') return failJob(row, `Section ${segment.index + 1} could not be generated. Retry this section; completed sections are retained.`);
    const video = outputVideo(history);
    if (video) {
      const file = partFile(row.id, segment.index);
      try {
        await downloadVideo(video, file,signalFor(row));
        const actual = await media.inspect(file);
        if (actual.width !== settings.render_width || actual.height !== settings.render_height || actual.frames < segment.frames || Math.abs(actual.fps - settings.fps) > 0.1) return failJob(row, `Section ${segment.index + 1} did not match the requested frame or length. Retry this section.`);
        segment.output = video; segment.actual = actual; segment.state = 'done';
        await persist(row, settings); stop(segment.id);
        return refreshSegmented(await get(row.id, row.user_id));
      } catch (error) {
        if (!error.invalidOutput) throw error;
        return failJob(row, `Section ${segment.index + 1} did not produce a valid MP4. Retry this section.`);
      }
    }
    if (history?.status?.completed) return failJob(row, `Section ${segment.index + 1} returned no video. Retry this section.`);
    const queue = (await api.get('/queue')).data;
    const live = tracker(segment.id)?.state();
    if ((queue.queue_running || []).some(item => item[1] === segment.id)) {
      const message = live?.status?.replace(/photo and instructions/g, 'prompt and starting frame').replace(/AI detail upscaling \(RealESRGAN\)/g, 'Encoding video').replace(/restored photo|generated photo|photo/g, 'video') || 'Rendering video…';
      return { ...row, ...sectionStatus(settings, segment, live?.progress, message) };
    }
    const position = (queue.queue_pending || []).findIndex(item => item[1] === segment.id);
    if (position < 0 && !history && Date.now() - segment.submitted_at > 120000) return failJob(row, `The AI server did not retain section ${segment.index + 1}. Retry this section.`);
    return { ...row, ...sectionStatus(settings, segment, 0, position >= 0 ? `Queued · position ${position + 1}` : 'Waiting for the AI server…') };
  }
  async function refresh(row) {
    if (row.state !== 'queued') { stop(row.id); return row; }
    if (config(row).segments?.length) return refreshSegmented(row);
    if (Date.now() - new Date(row.created_at).getTime() > 24 * 60 * 60 * 1000) {
      await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'", ['Video generation expired. Please start a new video.', row.id, row.user_id]);
      stop(row.id); return get(row.id, row.user_id);
    }
    const currentTracker = tracker(row.id), history = (await api.get(`/history/${row.id}`)).data[row.id];
    if (history?.status?.status_str === 'error') {
      const memory = history.status.messages?.some(message => /outofmemory|out of memory/i.test(JSON.stringify(message)));
      await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'",
        [memory ? 'The model ran out of memory. Choose Wan 2.1 · 1.3B or a shorter clip.' : 'Video generation failed. Edit your settings and try again.', row.id, row.user_id]);
    } else {
      const output = history?.outputs?.['19'];
      const video = [...(output?.images || []), ...(output?.videos || []), ...(output?.gifs || [])].find(item => /\.mp4$/i.test(item.filename || ''));
      if (video) {
        try { await save(row, video); }
        catch (error) {
          if (!error.invalidOutput) throw error;
          await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'", ['The AI server did not produce a valid MP4 video. Please try again.', row.id, row.user_id]);
        }
      }
      else if (history?.status?.completed || Date.now() - new Date(row.created_at).getTime() > 24 * 60 * 60 * 1000) {
        await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'", ['No video was returned. Please generate again.', row.id, row.user_id]);
      } else {
        const queue = (await api.get('/queue')).data;
        if ((queue.queue_running || []).some(item => item[1] === row.id)) {
          const live = currentTracker?.state(); row.progress = live?.progress ?? null;
          row.status = live?.status?.replace(/photo and instructions/g, 'prompt and starting frame').replace(/AI detail upscaling \(RealESRGAN\)/g, 'Encoding video').replace(/restored photo|generated photo|photo/g, 'video') || 'Rendering video…';
        } else {
          const position = (queue.queue_pending || []).findIndex(item => item[1] === row.id);
          row.status = position >= 0 ? `Queued · position ${position + 1}` : 'Waiting for the AI server…';
          if (position < 0 && !history && Date.now() - new Date(row.created_at).getTime() > 120000) {
            await db.query("UPDATE video_generations SET state = 'failed', error = ? WHERE id = ? AND user_id = ? AND state = 'queued'", ['The AI server did not retain this job. Please generate again.', row.id, row.user_id]);
          }
        }
      }
    }
    const updated = await get(row.id, row.user_id);
    if (updated.state !== 'queued') stop(row.id);
    return { ...updated, ...(updated.state === 'queued' ? { progress: row.progress, status: row.status } : {}) };
  }
  function refreshOnce(row) {
    if (!pending.has(row.id)) pending.set(row.id, (async () => {
      const connection = await db.getConnection(); let acquired = false,cancelCheck,controller;
      try {
        const [[lock]] = await connection.query('SELECT GET_LOCK(?, 0) AS acquired', [`video:${row.id}`]); acquired = Number(lock.acquired) === 1;
        if (!acquired) return get(row.id, row.user_id);
        controller=new AbortController();controls.set(row.id,controller);let checking=false;cancelCheck=setInterval(async()=>{if(checking)return;checking=true;try{if((await get(row.id,row.user_id)).state!=='queued')controller.abort(new GenerationCancelled());}catch(_){}finally{checking=false;}},1000);cancelCheck.unref?.();
        return await refresh(await get(row.id, row.user_id));
      }catch(error){if(controller?.signal.aborted||error.code==='GENERATION_CANCELLED')return get(row.id,row.user_id);throw error;
      } finally {
        clearInterval(cancelCheck);if(controls.get(row.id)===controller)controls.delete(row.id);
        if (acquired) await connection.query('SELECT RELEASE_LOCK(?)', [`video:${row.id}`]).catch(() => {});
        connection.release();
      }
    })().finally(() => pending.delete(row.id)));
    return pending.get(row.id);
  }
  async function refreshForClient(row) {
    if(row.state==='cancelling'){await settleCancellation(row).catch(()=>{});return get(row.id,row.user_id);}
    if (row.state !== 'queued') return row;
    let timer;
    try { return await Promise.race([refreshOnce(row), new Promise((resolve, reject) => { timer = setTimeout(() => { get(row.id, row.user_id).then(resolve, reject); }, 1500); })]); }
    finally { clearTimeout(timer); }
  }
  if (!deps.db) {
    let working = false;
    const worker = setInterval(async () => {
      if (working) return; working = true;
      try { const [rows] = await db.query("SELECT * FROM video_generations WHERE state IN ('queued','cancelling') ORDER BY created_at ASC LIMIT 10"); for (const row of rows) await (row.state==='cancelling'?settleCancellation(row):refreshOnce(row)).catch(() => {}); }
      catch (_) { /* Retry after startup migration or a temporary outage. */ }
      finally { working = false; }
    }, 5000); worker.unref();
  }
  return {
    settleCancellation,
    models: wrap(async (_req, res) => res.json(await models())),
    list: wrap(async (req, res) => {
      const [rows] = await db.query("SELECT * FROM video_generations WHERE user_id = ? AND state <> 'deleted' ORDER BY created_at DESC LIMIT 100", [req.user.id]);
      const updated = await Promise.allSettled(rows.map(refreshForClient));
      return res.json(updated.map((result, index) => response(result.status === 'fulfilled' ? result.value : rows[index])));
    }),
    listControls:wrap(async(req,res)=>res.json(await controlReferences.list(req.user.id))),
    uploadControl:wrap(async(req,res)=>res.status(201).json(await controlReferences.upload(req.user.id,req.file))),
    controlInfo:wrap(async(req,res)=>{const {file,...metadata}=await controlReferences.get(req.user.id,req.params.id);res.json(metadata);}),
    removeControl:wrap(async(req,res)=>{
      const [[active]]=await db.query("SELECT COUNT(*) AS count FROM video_generations WHERE user_id = ? AND state IN ('queued','cancelling') AND JSON_UNQUOTE(JSON_EXTRACT(config_json,'$.control_reference_id')) = ?",[req.user.id,req.params.id]);
      if(Number(active.count))throw fail(409,'Wait for the video using this guide to finish before removing it.');
      await controlReferences.remove(req.user.id,req.params.id);res.json({removed:true});
    }),
    start: wrap(async (req, res) => {
      const body = req.body || {}, prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '', negative = body.negative_prompt == null ? '' : body.negative_prompt;
      if (!prompt || prompt.length > 2000 || typeof negative !== 'string' || negative.length > 2000 || !uuid(body.request_key)) throw fail(400, 'Enter a prompt and keep each prompt within 2,000 characters.');
      const definition = videoModels.find(model => model.id === body.model);
      if(!definition)throw fail(400,'Choose an available video model.');
      if(body.parameters!==undefined&&(!body.parameters||typeof body.parameters!=='object'||Array.isArray(body.parameters)))throw fail(400,'Choose valid video parameters.');
      const parameters=require('../public/video-parameters').resolve(prompt,{...(body.parameters||{}),aspect_ratio:body.aspect_ratio||'16:9',seconds:body.seconds??3},definition.fps);
      const seconds=parameters.values.seconds,ratio=parameters.values.aspect_ratio;
      const referenceId = body.reference_image_id == null ? null : Number(body.reference_image_id);
      const endId=body.end_image_id==null?null:Number(body.end_image_id),guideId=body.control_reference_id||null,controlMode=body.control_mode||'edges';
      if(endId!==null&&(!Number.isSafeInteger(endId)||endId<1||!definition.supports_end_frame||!referenceId))throw fail(400,'Choose a starting and ending photo with a first/last-frame model.');
      if(guideId&&(!uuid(guideId)||!definition.supports_control_video))throw fail(400,'Choose a model that supports motion-guide video.');
      if(definition.requires_control_video&&!guideId)throw fail(400,'Upload a motion-guide video for this model.');
      if(!['edges','prepared'].includes(controlMode))throw fail(400,'Choose edge extraction or prepared control footage.');
      if(definition.single_segment&&seconds>5)throw fail(400,'Experimental models support samples up to 5 seconds.');

      if (!definition || !videoDurations.includes(seconds) || !(Object.hasOwn(sizes, ratio) || ratio === 'auto')) throw fail(400, 'Choose an available model, aspect ratio and clip length (up to 60 seconds).');
      if (ratio === 'auto' && !referenceId) throw fail(400, 'Add a starting photo to match its frame.');
      if (referenceId !== null && (!Number.isSafeInteger(referenceId) || referenceId < 1)) throw fail(400, 'Choose a valid reference photo.');
      if (definition.mode === 'image' && !referenceId) throw fail(400, 'This model requires a reference photo.');
      if (definition.mode === 'text' && referenceId) throw fail(400, 'Choose a photo-to-video model to use a reference photo.');
      const [[existing]] = await db.query('SELECT * FROM video_generations WHERE user_id = ? AND request_key = ?', [req.user.id, body.request_key]);
      if (existing) { if (existing.state === 'deleted') throw fail(409, 'This request was deleted. Start a new generation.'); return res.json(response(existing)); }
      const installed = await models(), available = installed.find(model => model.id === definition.id);
      if (!available) throw fail(400, 'This video model is not available on the AI server.');
      if (seconds > available.max_seconds) throw fail(400, 'Long videos need an installed photo-to-video model for continuation. Choose a model with a compatible image-to-video continuation, or a shorter duration.');
      try { await media.ensureAvailable(); } catch (_) { throw fail(503, 'Video processing is unavailable on this server.'); }
      const source = referenceId ? await ownedImages.get(req.user.id, referenceId, 'original') : null;
      const endSource=endId?await ownedImages.get(req.user.id,endId,'original'):null;
      if(guideId)await controlReferences.get(req.user.id,guideId);
      const sourceMetadata = source ? await require('sharp')(source.bytes, { limitInputPixels: 40000000 }).metadata() : null;
      const id = crypto.randomUUID(), [renderWidth, renderHeight] = videoDimensions(ratio, sourceMetadata, definition.id);
      const [assemblyWidth,assemblyHeight]=videoOutputDimensions(ratio,renderWidth,renderHeight);
      const [width,height]=require('../public/video-parameters').exportSize(assemblyWidth,assemblyHeight,parameters.values.resolution),plan=planVideoSegments(definition.id,seconds);
      const settings = { ...(endSource?{end_image_id:endId,end_path:`/uploads/${endSource.name}`} : {}),...(guideId?{control_reference_id:guideId,control_mode:controlMode}:{}),prompt,generation_prompt:parameters.generation_prompt,parameter_defaults:parameters.defaults,parameters:parameters.values,prompt_overrides:parameters.overrides,output_fps:parameters.output_fps,output_resolution:parameters.values.resolution,assembly_width:assemblyWidth,assembly_height:assemblyHeight,negative_prompt: negative.trim(), model: definition.id, seconds, aspect_ratio: ratio, width, height, frames: plan.targetFrames,
        render_width: renderWidth, render_height: renderHeight, target_frames: plan.targetFrames, transition_frames: plan.transitionFrames,
        segments: plan.segments.map((segment, index) => ({ ...segment, id: index ? crypto.randomUUID() : id })), started_at: Date.now(),
        fps: definition.fps, seed: crypto.randomInt(0, 2147483647), workflow_version: workflowVersion, ...(source ? { reference_image_id: referenceId, reference_path: `/uploads/${source.name}`, reference_fit: 'blur-contain' } : {}) };
      const connection = await db.getConnection();
      try {
        await connection.beginTransaction();
        await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
        const [[duplicate]] = await connection.query('SELECT * FROM video_generations WHERE user_id = ? AND request_key = ?', [req.user.id, body.request_key]);
        if (duplicate) {
          await connection.commit();
          if (duplicate.state === 'deleted') throw fail(409, 'This request was deleted. Start a new generation.');
          return res.json(response(duplicate));
        }
        const [[count]] = await connection.query("SELECT COUNT(*) AS count FROM video_generations WHERE user_id = ? AND state IN ('queued','cancelling')", [req.user.id]);
        if (Number(count.count) >= 1) throw fail(429, 'Wait for your current video to finish before starting another.');
        await connection.query("INSERT INTO video_generations (id, user_id, request_key, state, config_json) VALUES (?, ?, ?, 'queued', ?)", [id, req.user.id, body.request_key, JSON.stringify(settings)]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
      return res.status(202).json(response(await refreshOnce(await get(id, req.user.id))));
    }),
    status: wrap(async (req, res) => res.json(response(await refreshForClient(await get(req.params.id, req.user.id))))),
    cancel:wrap(async(req,res)=>{let row=await get(req.params.id,req.user.id);if(row.state==='queued')await db.query("UPDATE video_generations SET state = 'cancelling' WHERE id = ? AND user_id = ? AND state = 'queued'",[row.id,row.user_id]);row=await get(row.id,row.user_id);if(row.state==='cancelling'){controls.get(row.id)?.abort(new GenerationCancelled());void settleCancellation(row).catch(()=>{});}res.status(row.state==='cancelling'?202:200).json(response(row));}),
    retry: wrap(async (req, res) => {
      await media.ensureAvailable();
      const connection = await db.getConnection(); let row;
      try {
        await connection.beginTransaction();
        await connection.query('SELECT id FROM users WHERE id = ? FOR UPDATE', [req.user.id]);
        row = await get(req.params.id, req.user.id);
        if (row.state === 'queued' || row.state === 'saved') { await connection.commit(); return res.json(response(row)); }
        const settings = structuredClone(config(row));
        if (!settings.segments?.length) throw fail(409, 'Use settings to regenerate this older video.');
        const [[active]] = await connection.query("SELECT COUNT(*) AS count FROM video_generations WHERE user_id = ? AND state IN ('queued','cancelling')", [req.user.id]);
        if (Number(active.count)) throw fail(429, 'Wait for your active video to finish before retrying.');
        const unfinished = settings.segments.find(segment => segment.state !== 'done');
        if (unfinished) { stop(unfinished.id); unfinished.id = crypto.randomUUID(); unfinished.state = 'pending'; delete unfinished.submitted_at; }
        settings.started_at = Date.now();
        await connection.query("UPDATE video_generations SET state = 'queued', config_json = ?, error = NULL WHERE id = ? AND user_id = ? AND state IN ('failed','cancelled')", [JSON.stringify(settings), row.id, req.user.id]);
        await connection.commit();
      } catch (error) { await connection.rollback(); throw error; }
      finally { connection.release(); }
      return res.status(202).json(response(await refreshForClient(await get(row.id, req.user.id))));
    }),
    file: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id); if (row.state !== 'saved') throw fail(404, 'Video is not ready');
      const file = path.join(directory, `${row.id}.mp4`); await fs.access(file);
      res.setHeader('X-Content-Type-Options', 'nosniff'); res.type('video/mp4');
      return res.sendFile(file);
    }),
    download: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id); if (row.state !== 'saved') throw fail(404, 'Video is not ready');
      const file = path.join(directory, `${row.id}.mp4`); await fs.access(file); return res.download(file, `video-${row.id}.mp4`);
    }),
    remove: wrap(async (req, res) => {
      const row = await get(req.params.id, req.user.id); if (['queued','cancelling'].includes(row.state)) throw fail(409, 'Wait for video generation to finish before deleting it.');
      await fs.unlink(path.join(directory, `${row.id}.mp4`)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      await fs.rm(workDirectory(row.id), { recursive: true, force: true });
      await db.query("UPDATE video_generations SET state = 'deleted' WHERE id = ? AND user_id = ?", [row.id, req.user.id]);
      stop(row.id); return res.json({ message: 'Video deleted' });
    })
  };
}
module.exports = { createVideoController };
