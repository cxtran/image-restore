const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const sharp = require('sharp');
const express = require('express');
const { videoModels, buildVideoWorkflow, installedVideoModels, videoDimensions,workflowVersion,planVideoSegments,videoWorkflowVariants } = require('../utils/videoWorkflow');
const { createVideoController } = require('../controllers/videoController');
const response = () => ({ code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } });
const schemas = () => {
  const info = {};
  for (const model of videoModels) for (const variant of videoWorkflowVariants(model)) {
    const graph = buildVideoWorkflow({ model: model.id, prompt: 'Test', width: 512, height: 288, frames: 33, seed: 1, ...variant }, 'test');
    for (const node of Object.values(graph)) {
      info[node.class_type] ||= { input: { required: {} } };
      for (const key of ['unet_name','clip_name','clip_name1','clip_name2','vae_name','ckpt_name','text_encoder','lora_name','weight_dtype']) if (key in node.inputs) {
        info[node.class_type].input.required[key] ||= [[]];
        info[node.class_type].input.required[key][0].push(node.inputs[key]);
      }
    }
  }
  return info;
};
const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(100, 3)]);
async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'video-generation-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const jobs = new Map(), prompts = [], referenceUploads = [], extractedFrames = [], extractedIndices = [], failedChildren = new Set(),cancelledPrompts=[], schemasByType = schemas();
  let decodedExtraFrames=0,assemblyFailure=false;
  let completed = false, broken = false, downloadFailure = false, uploadFailure = false, ambiguous = false, rejection = false;
  let waiting = Promise.resolve();
  function select(sql, args) {
    const rows = [...jobs.values()];
    if (sql.includes('request_key =')) return [rows.filter(row => row.user_id === args[0] && row.request_key === args[1])];
    if (sql.includes('COUNT(*)')) return [[{ count: rows.filter(row => row.user_id === args[0] && (row.state === 'queued'||sql.includes("'cancelling'")&&row.state==='cancelling')).length }]];
    if (sql.includes('WHERE id =')) return [rows.filter(row => row.id === args[0] && row.user_id === args[1] && (!sql.includes("state <> 'deleted'") || row.state !== 'deleted'))];
    return [rows.filter(row => row.user_id === args[0] && row.state !== 'deleted')];
  }
  async function query(sql, args) {
    if (sql.startsWith('SELECT')) return select(sql, args);
    if (sql.startsWith('INSERT')) { jobs.set(args[0], { id: args[0], user_id: args[1], request_key: args[2], state: 'queued', config_json: args[3], created_at: new Date() }); return [{}]; }
    if (sql.startsWith('UPDATE')) {
      if(sql.includes("SET state = 'cancelling'")){const row=jobs.get(args[0]);if(row.state==='queued')row.state='cancelling';return [{affectedRows:1}];}
      if(sql.includes("SET state = 'cancelled'")){const row=jobs.get(args[0]);if(row.state==='cancelling')row.state='cancelled';return [{affectedRows:1}];}
      if (sql.includes("SET state = 'queued', config_json")) { const row = jobs.get(args[1]); row.state = 'queued'; row.config_json = args[0]; row.error = null; return [{ affectedRows: 1 }]; }
      if (sql.includes('SET config_json =')) { const row = jobs.get(args[1]); row.config_json = args[0]; return [{ affectedRows: 1 }]; }
      const error = sql.includes("state = 'failed'"); const row = jobs.get(args[error ? 1 : 0]);
      assert.equal(row.user_id, args[error ? 2 : 1]);
      if (!sql.includes("AND state = 'queued'") || row.state === 'queued') { row.state = error ? 'failed' : sql.includes("state = 'saved'") ? 'saved' : 'deleted'; row.error = error ? args[0] : null; }
      return [{ affectedRows: 1 }];
    }
    throw new Error(sql);
  }
  const db = { query, getConnection: async () => {
    let release;
    return { beginTransaction: async () => {}, query: async (sql, args) => {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
      if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
      if (sql.includes('FOR UPDATE')) { const previous = waiting; waiting = new Promise(resolve => { release = resolve; }); await previous; return [[{ id: args[0] }]]; }
      return query(sql, args);
    }, commit: async () => { release?.(); }, rollback: async () => { release?.(); }, release: () => { release?.(); } };
  } };
  const bytes = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="24"><rect width="32" height="24" fill="#446677"/><rect width="32" height="2" fill="#ff0000"/><rect y="22" width="32" height="2" fill="#00ff00"/></svg>')).png().toBuffer();
  const client = {
    get: async url => {
      if (url.startsWith('/object_info/')) { const type = url.split('/').pop(); return { data: { [type]: schemasByType[type] } }; }
      if (url.startsWith('/history/')) {
        const id = url.split('/').pop();
        if (failedChildren.has(id)) return { data: { [id]: { status: { status_str: 'error' } } } };
        return { data: completed ? { [id]: { outputs: { '19': { images: [{ filename: 'clip.mp4', subfolder: 'Photo-Studio', type: 'output' }] } }, status: { completed: true } } } : {} };
      }
      if (url === '/view') { if (downloadFailure) throw new Error('Temporary download failure'); return { data: broken ? Buffer.from('invalid output') : mp4 }; }
      if (url === '/queue') return { data: { queue_running: [...jobs.values()].filter(row => row.state === 'queued').flatMap(row => JSON.parse(row.config_json).segments.filter(segment => segment.state === 'submitted').map(segment => [0, segment.id])), queue_pending: [] } };
      throw new Error(url);
    },
    post: async (url, body) => {
      if(url.startsWith('/api/jobs/')&&url.endsWith('/cancel')){cancelledPrompts.push(url.split('/')[3]);return {data:{cancelled:true}};}
      if (url === '/upload/image') { if (uploadFailure) throw new Error('Upload failed'); referenceUploads.push(body._streams.find(Buffer.isBuffer)); return { data: { name: 'reference.png', subfolder: '' } }; }
      assert.equal(url, '/prompt'); prompts.push(body);
      if (ambiguous) throw new Error('Response lost after submission');
      if (rejection) throw Object.assign(new Error('Rejected'), { response: { status: 400 } });
      return { data: {} };
    }
  };
  const guidePreparations=[];
  const media = {
    prepareControl:async(input,output,settings)=>{guidePreparations.push(settings);await fs.writeFile(output,mp4);},
    ensureAvailable: async () => {},
    inspect: async file => {
      const row = [...jobs.values()].find(row => file.includes(row.id)), settings = JSON.parse(row.config_json);
      const index = Number(path.basename(file, '.mp4'));
      return { width: settings.render_width, height: settings.render_height, fps: settings.fps, frames: settings.segments[index].frames+decodedExtraFrames };
    },
    lastFrame: async file => { extractedFrames.push(file); extractedIndices.push(null); return bytes; },
    frameAt: async (file,index) => { extractedFrames.push(file); extractedIndices.push(index); return bytes; },
    assemble: async (files, _settings, destination) => { if(assemblyFailure)throw new Error('Export failed');await fs.copyFile(files[0], destination); }
  };
  const dependencies = { db, client, directory, media, controlReferences:{get:async(user,id)=>{if(user!==9||id!=='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa')throw Object.assign(new Error('Guide not found'),{status:404});return {file:path.join(directory,'private-guide.mp4')};}},ownedImages: { get: async (userId, imageId, version) => {
    assert.equal(version, 'original'); if (userId !== 9 || imageId !== 7) throw Object.assign(new Error('Photo not found'), { status: 404 });
    return { bytes, name: 'owned-original.png' };
  } } };
  const controller = createVideoController(dependencies);
  const request = body => ({ user: { id: 9 }, body: { prompt: 'A calm lake with slow camera movement', negative_prompt: 'flicker, blur', model: 'wan21-small', aspect_ratio: '16:9', seconds: 2, request_key: crypto.randomUUID(), ...body } });
  async function start(req = request()) { const res = response(); await controller.start(req, res); return res; }
  return { controller, jobs, prompts,guidePreparations,cancelledPrompts, referenceUploads, extractedFrames, extractedIndices, failedChildren, directory, request, start, restart: () => createVideoController(dependencies), setAssemblyFailure: value=>{assemblyFailure=value;},setDecodedExtraFrames: value => { decodedExtraFrames=value; }, setCompleted: value => { completed = value; }, setBroken: value => { broken = value; }, setDownloadFailure: value => { downloadFailure = value; }, setUploadFailure: value => { uploadFailure = value; }, setAmbiguous: value => { ambiguous = value; }, setRejection: value => { rejection = value; } };
}

test('video workflows wire installed Wan models, reference modes, prompts and H.264 export', () => {
  for (const model of videoModels) for (const referenceImage of model.mode === 'both' ? [undefined, 'reference.png'] : [model.mode === 'image' ? 'reference.png' : undefined]) {
    const graph = buildVideoWorkflow({ model: model.id, prompt: 'A calm lake', negative_prompt: 'flicker', width: 512, height: 288, frames: 49, seed: 123, referenceImage }, 'job');
    assert.equal(graph['6'].inputs.text??graph['6'].inputs.qwen25_7b, 'A calm lake'); assert.equal(graph['7'].inputs.text??graph['7'].inputs.qwen25_7b, 'flicker');
    assert.equal(graph['19'].inputs.format, 'mp4'); assert.equal(graph['19'].inputs['format.codec'], 'h264');
    assert.equal(graph['20'].inputs.fps, model.fps); assert.equal(graph['12'].inputs.length, 49); assert.equal(graph['17'].inputs.seed??graph['17'].inputs.noise_seed??graph['24']?.inputs.noise_seed, 123);
    assert.equal(!!graph['1'], !!referenceImage);
    for (const node of Object.values(graph)) for (const value of Object.values(node.inputs)) if (Array.isArray(value)) assert.ok(graph[value[0]], `${model.id}: linked node exists`);
  }
  assert.throws(() => buildVideoWorkflow({ model: 'wan21-photo' }, 'job'), /reference photo/);
  assert.throws(() => buildVideoWorkflow({ model: 'wan21-small', referenceImage: 'x.png' }, 'job'), /text only/);
});

test('video inventory excludes incomplete files and missing video-export or reference nodes', () => {
  const info = schemas(); assert.equal(installedVideoModels(info).length, videoModels.filter(m=>!m.retired).length);
  info.VAELoader.input.required.vae_name[0] = ['wan_2.1_vae.safetensors']; assert.equal(installedVideoModels(info).some(model => model.id === 'wan22-5b'), false);
  delete info.CLIPVisionEncode; assert.equal(installedVideoModels(info).some(model => model.id === 'wan21-photo'), false);
  delete info.SaveVideo; assert.deepEqual(installedVideoModels(info), []);
});

test('video jobs save one private MP4, survive repeat/concurrent polls, and scope status to owner', async t => {
  const f = await fixture(t), req = f.request(); const started = await f.start(req); assert.equal(started.code, 202); assert.equal(started.body.frames, 32);
  assert.equal(started.body.negative_prompt, 'flicker, blur'); assert.equal(started.body.path, null);
  const duplicate = await f.start(req); assert.equal(duplicate.body.id, started.body.id); assert.equal(f.prompts.length, 1);
  f.setCompleted(true);
  const request = { user: { id: 9 }, params: { id: started.body.id } }, a = response(), b = response();
  await Promise.all([f.controller.status(request, a), f.controller.status(request, b)]);
  assert.equal(a.body.state, 'saved'); assert.equal(a.body.progress, 100); assert.equal(a.body.path, `/api/videos/${a.body.id}/file`);
  assert.deepEqual(await fs.readFile(path.join(f.directory, `${a.body.id}.mp4`)), mp4);
  assert.equal((await fs.readdir(f.directory)).length, 1);
  const other = response(); await f.controller.status({ ...request, user: { id: 10 } }, other); assert.equal(other.code, 404);
});

test('per-account reservation prevents simultaneous video submissions and duplicate request keys', async t => {
  const f = await fixture(t); const [a, b] = await Promise.all([f.start(), f.start()]);
  assert.deepEqual([a.code, b.code].sort(), [202, 429]); assert.equal(f.prompts.length, 1);
  const g = await fixture(t), req = g.request(); const both = await Promise.all([g.start(req), g.start(req)]);
  assert.equal(both[0].body.id, both[1].body.id); assert.equal(g.prompts.length, 1);
});

test('refreshing video history completes finished jobs and permits the next video without reloading', async t => {
  const f = await fixture(t), request = f.request(), first = await f.start(request);
  const running = response(); await f.controller.list({ user: { id: 9 } }, running);
  assert.equal(running.body[0].state, 'queued');
  assert.equal(running.body[0].request_key, request.body.request_key);
  f.setCompleted(true);
  const ready = response(); await f.controller.list({ user: { id: 9 } }, ready);
  assert.equal(ready.body[0].id, first.body.id);
  assert.equal(ready.body[0].state, 'saved');
  const second = await f.start();
  assert.equal(second.code, 202); assert.notEqual(second.body.id, first.body.id);
  assert.equal(f.prompts.length, 2);
});

test('a temporary progress/download failure does not prevent history from recovering later', async t => {
  const f = await fixture(t), first = await f.start(); f.setCompleted(true); f.setDownloadFailure(true);
  const unavailable = response(); await f.controller.list({ user: { id: 9 } }, unavailable);
  assert.equal(unavailable.code, 200); assert.equal(unavailable.body[0].state, 'queued');
  f.setDownloadFailure(false);
  const recovered = response(); await f.controller.list({ user: { id: 9 } }, recovered);
  assert.equal(recovered.body[0].state, 'saved'); assert.equal(recovered.body[0].id, first.body.id);
  const anotherUser = response(); await f.controller.list({ user: { id: 10 } }, anotherUser);
  assert.deepEqual(anotherUser.body, []);
  assert.equal((await f.start()).code, 202);
});

test('video parameter defaults persist while prompt overrides control export and native generation stays bounded',async t=>{
  const f=await fixture(t),prompt='A quiet garden. Aspect ratio: 9:16; Lens: 85mm; Aperture: f/2.8; Resolution: 1080p; FPS: 30; Duration: 8 seconds';
  const started=await f.start(f.request({model:'wan22-5b',seconds:2,prompt,parameters:{lens:'50mm',aperture:'f/4',resolution:'720p',frame_rate:'16',palette:'Ivory and gold'}}));
  assert.equal(started.code,202);assert.equal(started.body.width,1080);assert.equal(started.body.height,1920);assert.equal(started.body.fps,30);assert.equal(started.body.native_fps,24);assert.equal(started.body.frames,240);assert.equal(started.body.seconds,8);
  assert.equal(started.body.prompt,prompt);assert.equal(started.body.parameter_defaults.lens,'50mm');assert.equal(started.body.parameters.lens,'85mm');
  const settings=JSON.parse(f.jobs.get(started.body.id).config_json);assert.equal(settings.fps,24);assert.equal(settings.target_frames,192);assert.equal(settings.render_width,704);assert.equal(settings.render_height,1280);
  const graph=f.prompts[0].prompt;assert.equal(graph['20'].inputs.fps,24);assert.match(graph['6'].inputs.text,/Ivory and gold/);assert.ok(!graph['6'].inputs.text.includes('50mm'));assert.ok(!graph['6'].inputs.text.includes('f/4'));
});

test('export failures stop automatic retry loops and can retry retained sections without another AI submission',async t=>{
  const f=await fixture(t),started=await f.start();f.setCompleted(true);f.setAssemblyFailure(true);
  const req={user:{id:9},params:{id:started.body.id}},res=response();await f.controller.status(req,res);assert.equal(res.body.state,'failed');assert.match(res.body.error,/final export failed/);assert.equal(res.body.can_retry_export,true);
  f.setAssemblyFailure(false);const retry=response();await f.controller.retry(req,retry);assert.equal(retry.body.state,'saved');assert.equal(f.prompts.length,1);
});

test('reference-video generation checks photo ownership and reuses original without changing it', async t => {
  const f = await fixture(t);
  const other = await f.start(f.request({ model: 'wan22-5b', reference_image_id: 8 })); assert.equal(other.code, 404); assert.equal(f.jobs.size, 0);
  const started = await f.start(f.request({ model: 'wan22-5b', reference_image_id: 7 })); assert.equal(started.code, 202);
  assert.equal(started.body.reference_path, '/uploads/owned-original.png'); assert.equal(started.body.frames, 48);
  assert.deepEqual(f.prompts[0].prompt['12'].inputs.start_image, ['1', 0]);
  assert.equal(f.prompts[0].prompt['1'].inputs.image, 'reference.png');
  assert.equal(started.body.workflow_version, workflowVersion);
  assert.equal(started.body.reference_fit, 'blur-contain');
  const { data, info } = await sharp(f.referenceUploads[0]).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
  assert.notDeepEqual(pixel(0, info.height / 2), [128, 128, 128], 'Extended photo background fills the frame instead of gray borders');
  assert.deepEqual(pixel(info.width / 2, 1), [255, 0, 0], 'Top edge of the original survives');
  assert.deepEqual(pixel(info.width / 2, info.height - 2), [0, 255, 0], 'Bottom edge of the original survives');
});

test('Match photo follows the full source orientation and keeps Wan dimensions aligned', () => {
  assert.deepEqual(videoDimensions('auto', { width: 900, height: 1600 }), [464, 832]);
  assert.deepEqual(videoDimensions('auto', { width: 1600, height: 900, orientation: 6 }), [464, 832]);
  assert.deepEqual(videoDimensions('auto', { width: 1600, height: 900 }), [832, 464]);
  assert.deepEqual(videoDimensions('auto', { width: 1200, height: 1200 }), [624, 624]);
  assert.deepEqual(videoDimensions('16:9', null), [832, 480]);
  assert.deepEqual(videoDimensions('16:9', null, 'wan22-5b'), [1280, 704]);
  assert.deepEqual(videoDimensions('auto', { width: 900, height: 1600 }, 'wan22-5b'), [704, 1280]);
  assert.throws(() => videoDimensions('auto', null), /starting photo/);
});

test('photo-matched requests store the computed frame instead of silently cropping to landscape', async t => {
  const f = await fixture(t);
  const started = await f.start(f.request({ model: 'wan22-5b', reference_image_id: 7, aspect_ratio: 'auto' }));
  assert.equal(started.code, 202);
  assert.equal(started.body.aspect_ratio, 'auto');
  assert.equal(started.body.width, 1088); assert.equal(started.body.height, 832);
  assert.equal(f.prompts[0].prompt['12'].inputs.height, 832);
});

test('new video jobs use model-specific quality presets and the standard VAE decoder', async t => {
  const f = await fixture(t), started = await f.start();
  assert.equal(started.body.width, 832); assert.equal(started.body.height, 468);
  assert.equal(f.prompts[0].prompt['18'].class_type, 'VAEDecode');
  assert.equal(f.prompts[0].prompt['3'].inputs.unet_name, 'Wan2_1-T2V-1_3B_bf16.safetensors');
  assert.equal(f.prompts[0].prompt['17'].inputs.steps, 30);
});

test('video requests validate prompts, duration, ratios, modes, references and keys before submitting', async t => {
  const f = await fixture(t);
  for (const body of [{ prompt: '' }, { prompt: 'x'.repeat(2001) }, { negative_prompt: {} }, { negative_prompt: 'x'.repeat(2001) }, { seconds: 100 }, { aspect_ratio: '__proto__' }, { aspect_ratio: 'auto' }, { model: 'missing' }, { model: 'wan21-photo' }, { reference_image_id: 7 }, { model: 'wan22-5b', reference_image_id: '../' }, { request_key: '../bad' }]) {
    const res = await f.start(f.request(body)); assert.equal(res.code, 400, JSON.stringify(body));
  }
  assert.equal(f.prompts.length, 0); assert.equal(f.jobs.size, 0);
});

test('lost submit responses keep the durable job, while explicit rejection and reference failures become retryable errors', async t => {
  const f = await fixture(t); f.setAmbiguous(true); const req = f.request(), started = await f.start(req); assert.equal(started.body.state, 'queued');
  const again = await f.start(req); assert.equal(again.body.id, started.body.id); assert.equal(f.prompts.length, 1);
  const g = await fixture(t); g.setRejection(true); assert.equal((await g.start()).body.state, 'failed');
  const h = await fixture(t); h.setUploadFailure(true); const upload = await h.start(h.request({ model: 'wan22-5b', reference_image_id: 7 })); assert.equal(upload.body.state, 'failed'); assert.equal(h.prompts.length, 0);
});

test('video storage retries transient download failures and cleans invalid output instead of leaving a stuck job', async t => {
  const f = await fixture(t); const started = await f.start(); const req = { user: { id: 9 }, params: { id: started.body.id } };
  f.setCompleted(true); f.setDownloadFailure(true); const failed = response(); await f.controller.status(req, failed); assert.equal(failed.code, 503); assert.equal(f.jobs.get(started.body.id).state, 'queued');
  f.setDownloadFailure(false); f.setBroken(true); const invalid = response(); await f.controller.status(req, invalid); assert.equal(invalid.body.state, 'failed'); assert.match(invalid.body.error, /valid MP4/); assert.deepEqual(await fs.readdir(f.directory), []);
});

test('videos stream with byte ranges, download privately, and are removed without allowing queued deletion', async t => {
  const f = await fixture(t); const started = await f.start(), id = started.body.id;
  const pendingDelete = response(); await f.controller.remove({ user: { id: 9 }, params: { id } }, pendingDelete); assert.equal(pendingDelete.code, 409);
  f.setCompleted(true); await f.controller.status({ user: { id: 9 }, params: { id } }, response());
  const app = express(); app.use((req, _res, next) => { req.user = { id: req.headers['x-owner'] === 'other' ? 10 : 9 }; next(); });
  app.get('/:id/file', f.controller.file); app.get('/:id/download', f.controller.download);
  const server = app.listen(0); await new Promise(resolve => server.once('listening', resolve)); t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/${id}`;
  const range = await fetch(base + '/file', { headers: { Range: 'bytes=0-11' } }); assert.equal(range.status, 206); assert.equal(range.headers.get('content-type'), 'video/mp4'); assert.equal((await range.arrayBuffer()).byteLength, 12);
  const other = await fetch(base + '/file', { headers: { 'x-owner': 'other' } }); assert.equal(other.status, 404); await other.text();
  const download = await fetch(base + '/download'); assert.equal(download.status, 200); assert.match(download.headers.get('content-disposition'), /attachment.*video-/); await download.arrayBuffer();
  const removed = response(); await f.controller.remove({ user: { id: 9 }, params: { id } }, removed); assert.equal(removed.code, 200);
  assert.equal((await fetch(base + '/file')).status, 404); assert.deepEqual(await fs.readdir(f.directory), []);
});

test('8-second jobs continue from the overlap boundary and keep one public job until joined', async t => {
  const f = await fixture(t), started = await f.start(f.request({ model: 'wan22-5b', seconds: 8 }));
  assert.equal(started.code, 202); assert.equal(started.body.segment_count, 2); assert.equal(started.body.frames, 192);
  assert.equal(started.body.width, 1280); assert.equal(started.body.height, 720);
  assert.equal(started.body.segments, undefined, 'Internal child IDs and filenames are not exposed');
  const req = { user: { id: 9 }, params: { id: started.body.id } };
  f.setCompleted(true);
  const section = response(); await f.controller.status(req, section);
  assert.equal(section.body.state, 'queued'); assert.equal(section.body.completed_segments, 1); assert.equal(section.body.current_segment, 2);
  assert.equal(section.body.path, null); assert.ok(section.body.progress < 100);
  assert.equal(f.prompts.length, 2); assert.equal(f.extractedFrames.length, 1);
  assert.equal(path.basename(f.extractedFrames[0]), '0.mp4');
  const configuration=JSON.parse(f.jobs.get(started.body.id).config_json);
  assert.equal(f.extractedIndices[0],configuration.segments[0].frames-configuration.transition_frames-1);
  assert.equal(f.prompts[1].prompt['1'].inputs.image, 'reference.png');
  assert.match(f.prompts[1].prompt['6'].inputs.text, /Continue the same unbroken shot/);
  assert.equal(f.prompts[1].prompt['17'].inputs.seed, f.prompts[0].prompt['17'].inputs.seed);
  const finished = response(); await f.controller.status(req, finished);
  assert.equal(finished.body.state, 'saved'); assert.equal(finished.body.completed_segments, 2);
  assert.equal((await fs.readdir(f.directory)).length, 1, 'Intermediate sections are removed after export');
});

test('new continuations use the planned overlap boundary even if the model returns extra frames',async t=>{
  const f=await fixture(t);f.setDecodedExtraFrames(8);
  const started=await f.start(f.request({model:'wan22-5b',seconds:8}));f.setCompleted(true);
  const res=response();await f.controller.status({user:{id:9},params:{id:started.body.id}},res);
  const settings=JSON.parse(f.jobs.get(started.body.id).config_json),prior=settings.segments[0];
  assert.equal(prior.actual.frames,prior.frames+8);assert.equal(f.extractedIndices[0],prior.frames-settings.transition_frames-1);
});

test('existing version-four jobs retain their original continuation contract',async t=>{
  const f=await fixture(t),started=await f.start(f.request({model:'wan22-5b',seconds:8}));
  const row=f.jobs.get(started.body.id),settings=JSON.parse(row.config_json);settings.workflow_version=4;row.config_json=JSON.stringify(settings);
  f.setCompleted(true);await f.controller.status({user:{id:9},params:{id:started.body.id}},response());
  assert.deepEqual(f.extractedIndices,[null]);assert.match(f.prompts[1].prompt['6'].inputs.text,/supplied final frame/);
});

test('text-only long jobs pin an installed image-to-video model for later sections', async t => {
  const f = await fixture(t), started = await f.start(f.request({ seconds: 10 }));
  assert.equal(started.code, 202); assert.ok(started.body.segment_count > 1);
  f.setCompleted(true); await f.controller.status({ user: { id: 9 }, params: { id: started.body.id } }, response());
  assert.equal(f.prompts[0].prompt['3'].inputs.unet_name, 'Wan2_1-T2V-1_3B_bf16.safetensors');
  assert.equal(f.prompts[1].prompt['3'].inputs.unet_name, 'Wan2_1-I2V-14B-480P_fp8_e5m2.safetensors');
  assert.equal(f.prompts[1].prompt['12'].class_type, 'WanImageToVideo');
});

test('restarting during a long job resumes persisted sections without resubmitting completed work', async t => {
  const f = await fixture(t), started = await f.start(f.request({ model: 'wan22-5b', seconds: 8 }));
  const req = { user: { id: 9 }, params: { id: started.body.id } };
  f.setCompleted(true); await f.controller.status(req, response());
  assert.equal(f.prompts.length, 2);
  f.setCompleted(false);
  const restarted = f.restart(), running = response(); await restarted.status(req, running);
  assert.equal(running.body.completed_segments, 1); assert.equal(f.prompts.length, 2);
  f.setCompleted(true);
  const complete = response(); await restarted.status(req, complete);
  assert.equal(complete.body.state, 'saved'); assert.equal(f.prompts.length, 2);
});

test('retrying an unfinished section retains the first section and is owner-scoped and idempotent', async t => {
  const f = await fixture(t), started = await f.start(f.request({ model: 'wan22-5b', seconds: 8 }));
  const req = { user: { id: 9 }, params: { id: started.body.id } };
  f.setCompleted(true); await f.controller.status(req, response());
  const failedId = f.prompts[1].prompt_id; f.failedChildren.add(failedId);
  const failed = response(); await f.controller.status(req, failed);
  assert.equal(failed.body.state, 'failed'); assert.equal(failed.body.can_resume, true);
  const other = response(); await f.controller.retry({ ...req, user: { id: 10 } }, other); assert.equal(other.code, 404);
  f.setCompleted(false);
  const resumed = response(); await f.controller.retry(req, resumed);
  assert.equal(resumed.body.state, 'queued'); assert.equal(resumed.body.completed_segments, 1);
  assert.equal(f.prompts.length, 3); assert.notEqual(f.prompts[2].prompt_id, failedId);
  const twice = response(); await f.controller.retry(req, twice); assert.equal(f.prompts.length, 3);
  f.setCompleted(true); const done = response(); await f.controller.status(req, done);
  assert.equal(done.body.state, 'saved'); assert.equal(f.prompts.filter(prompt => prompt.prompt_id === started.body.id).length, 1);
});


test('expanded models use dual Wan experts, native Hunyuan conditioning, and video-only LTX graphs',()=>{
 const settings={prompt:'A person walks through a quiet garden.',width:1280,height:720,frames:65,seed:7,referenceImage:'frame.jpg'};
 const dual=buildVideoWorkflow({...settings,model:'wan22-photo'},'quality');
 assert.equal(dual['16'].class_type,'KSamplerAdvanced');assert.equal(dual['17'].inputs.add_noise,'disable');assert.equal(dual['16'].inputs.end_at_step,dual['17'].inputs.start_at_step);assert.deepEqual(dual['17'].inputs.latent_image,['16',0]);
 assert.match(dual['3'].inputs.unet_name,/high_noise/);assert.match(dual['13'].inputs.unet_name,/low_noise/);
 const hunyuan=buildVideoWorkflow({...settings,model:'hunyuan15-photo'},'quality');assert.equal(hunyuan['4'].inputs.type,'hunyuan_video_15');assert.equal(hunyuan['12'].class_type,'HunyuanVideo15ImageToVideo');
 const ltx=buildVideoWorkflow({...settings,model:'ltx23',height:704},'quality');assert.equal(ltx['3'].class_type,'CheckpointLoaderSimple');assert.equal(ltx['12'].class_type,'LTXVImgToVideo');assert.equal(ltx['4'].class_type,'LTXAVTextEncoderLoader');
 for(const model of videoModels){const graph=buildVideoWorkflow({...settings,model:model.id,referenceImage:model.mode==='text'?undefined:'frame.jpg'},'silent');assert.equal(graph['20'].inputs.audio,undefined);assert.ok(Object.values(graph).every(node=>!/Audio|Music/.test(node.class_type)));}
 assert.deepEqual(videoDimensions('16:9',null,'wan22-photo'),[1280,720]);assert.deepEqual(videoDimensions('16:9',null,'ltx23'),[1280,704]);
 assert.ok(planVideoSegments('wan22-large',10).segments.slice(1).every(segment=>segment.model==='wan22-photo'));
 assert.ok(planVideoSegments('hunyuan15-text',10).segments.slice(1).every(segment=>segment.model==='hunyuan15-photo'));
 for(const seconds of [2,3,5,8,10,15,20,30,60])assert.ok(planVideoSegments('ltx23',seconds).segments.every(segment=>(segment.frames-1)%8===0));
 const info=schemas();info.UNETLoader.input.required.unet_name[0]=info.UNETLoader.input.required.unet_name[0].filter(name=>name!=='wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors');assert.ok(!installedVideoModels(info).some(model=>model.id==='wan22-photo'));assert.ok(installedVideoModels(info).some(model=>model.id==='wan22-large'));
 info.LTXAVTextEncoderLoader.input.required.text_encoder[0]=[];assert.ok(!installedVideoModels(info).some(model=>model.id==='ltx23'));
});

test('fast Wan uses mode-matched LightX2V pairs and the template four-step schedule',()=>{
 for(const model of ['wan22-fast','wan22-fast-hd'])for(const image of [false,true]){
  const graph=buildVideoWorkflow({model,prompt:'A gentle original scene',width:832,height:480,frames:97,seed:48217,...(image?{referenceImage:'scene.png'}:{})},'fast-check');
  const mode=image?'i2v':'t2v';
  assert.ok(graph['3'].inputs.unet_name.includes('_'+mode+'_high_noise_'));
  assert.ok(graph['13'].inputs.unet_name.includes('_'+mode+'_low_noise_'));
  assert.ok(graph['22'].inputs.lora_name.includes('_'+mode+'_lightx2v_4steps_'));
  assert.ok(graph['23'].inputs.lora_name.includes('_'+mode+'_lightx2v_4steps_'));
  assert.equal(graph['22'].inputs.strength_model,1);assert.equal(graph['23'].inputs.strength_model,1);
  assert.deepEqual(graph['10'].inputs.model,['22',0]);assert.deepEqual(graph['14'].inputs.model,['23',0]);
  assert.deepEqual([graph['16'].inputs.steps,graph['16'].inputs.cfg,graph['16'].inputs.start_at_step,graph['16'].inputs.end_at_step],[4,1,0,2]);
  assert.deepEqual([graph['17'].inputs.steps,graph['17'].inputs.cfg,graph['17'].inputs.start_at_step,graph['17'].inputs.end_at_step],[4,1,2,4]);
  assert.equal(graph['20'].inputs.fps,16);assert.ok(!Object.values(graph).some(n=>/Audio|Music/.test(n.class_type)));
 }
 const info=schemas();info.LoraLoaderModelOnly.input.required.lora_name[0]=info.LoraLoaderModelOnly.input.required.lora_name[0].filter(name=>!name.includes('i2v_lightx2v_4steps_lora_v1_low'));
 assert.ok(!installedVideoModels(info).some(m=>m.id==='wan22-fast'));
 assert.ok(installedVideoModels(info).some(m=>m.id==='wan22-photo'),'Ordinary Wan remains available without the acceleration LoRA');
 assert.ok(planVideoSegments('wan22-fast',10).segments.every(s=>s.model==='wan22-fast'));
 const sixSeconds=planVideoSegments('wan22-fast',6);assert.equal(sixSeconds.segments.length,1,'A six-second fast clip must not be split into two costly AI renders');assert.equal(sixSeconds.segments[0].frames,97);assert.equal(sixSeconds.targetFrames,96);
 assert.equal(planVideoSegments('wan22-photo',6).segments.length,2,'Existing model limits remain unchanged');
 assert.deepEqual(videoDimensions('16:9',null,'wan22-fast'),[832,480]);assert.deepEqual(videoDimensions('16:9',null,'wan22-fast-hd'),[1280,720]);
});

test('server-template I2V preset keeps the fast expert schedule and native decoder',()=>{
 const model='wan22-comfy-i2v',graph=buildVideoWorkflow({model,referenceImage:'scene.png',prompt:'A gentle original scene',width:704,height:400,frames:81,seed:48217},'template-check');
 assert.equal(graph['18'].class_type,'VAEDecode');assert.deepEqual(graph['18'].inputs,{samples:['17',0],vae:['5',0]});
 assert.match(graph['3'].inputs.unet_name,/i2v_high_noise/);assert.match(graph['13'].inputs.unet_name,/i2v_low_noise/);
 assert.match(graph['22'].inputs.lora_name,/i2v_lightx2v_4steps_lora_v1_high/);assert.match(graph['23'].inputs.lora_name,/i2v_lightx2v_4steps_lora_v1_low/);
 for(const sampler of ['16','17']){assert.equal(graph[sampler].inputs.steps,4);assert.equal(graph[sampler].inputs.cfg,1);assert.equal(graph[sampler].inputs.sampler_name,'euler');assert.equal(graph[sampler].inputs.scheduler,'simple');}
 assert.equal(graph['10'].inputs.shift,5);assert.equal(graph['14'].inputs.shift,5);assert.equal(graph['20'].inputs.fps,16);
 assert.deepEqual(videoDimensions('16:9',null,model),[704,400]);assert.equal(planVideoSegments(model,5).segments.length,1);assert.equal(planVideoSegments(model,5).segments[0].frames,81);
 assert.throws(()=>buildVideoWorkflow({model,prompt:'Test',width:704,height:400,frames:81,seed:1},'template-check'),/reference photo is required/);
 assert.ok(Object.values(graph).every(node=>!/Audio|Music/.test(node.class_type)));
 const info=schemas();info.LoraLoaderModelOnly.input.required.lora_name[0]=info.LoraLoaderModelOnly.input.required.lora_name[0].filter(name=>!name.includes('t2v_'));
 assert.ok(installedVideoModels(info).some(item=>item.id===model),'I2V-only profile does not require T2V weights');
});


test('video cancellation is owner-scoped, stops only its unfinished prompt and can resume completed sections',async t=>{
 const f=await fixture(t),started=await f.start(f.request({model:'wan22-5b',seconds:8})),id=started.body.id;
 f.setCompleted(true);let res=response();await f.controller.status({params:{id},user:{id:9}},res);f.setCompleted(false);
 const before=JSON.parse(f.jobs.get(id).config_json),done=before.segments.find(segment=>segment.state==='done'),unfinished=before.segments.find(segment=>segment.state==='submitted');assert.ok(done&&unfinished);
 res=response();await f.controller.cancel({params:{id},user:{id:10}},res);assert.equal(res.code,404);assert.deepEqual(f.cancelledPrompts,[]);
 res=response();await f.controller.cancel({params:{id},user:{id:9}},res);assert.equal(res.code,202);await f.controller.settleCancellation(f.jobs.get(id));assert.equal(f.jobs.get(id).state,'cancelled');assert.deepEqual(f.cancelledPrompts,[unfinished.id]);assert.ok(!f.cancelledPrompts.includes(done.id));
 res=response();await f.controller.cancel({params:{id},user:{id:9}},res);assert.equal(res.body.state,'cancelled');assert.equal(f.cancelledPrompts.length,1);
 const count=f.prompts.length;res=response();await f.controller.retry({params:{id},user:{id:9}},res);assert.equal(res.body.state,'queued');assert.equal(res.body.completed_segments,1);assert.equal(f.prompts.length,count+1);assert.notEqual(f.prompts.at(-1).prompt_id,unfinished.id);
 f.setCompleted(true);res=response();await f.controller.status({params:{id},user:{id:9}},res);assert.equal(res.body.state,'saved');const cancellations=f.cancelledPrompts.length;res=response();await f.controller.cancel({params:{id},user:{id:9}},res);assert.equal(res.body.state,'saved');assert.equal(f.cancelledPrompts.length,cancellations);
});


test('LTX correction preserves old jobs and keeps new dev sampling video-only',()=>{
 const settings={model:'ltx23',prompt:'A person walking slowly',width:1280,height:704,frames:49,seed:42,referenceImage:'reference.png'};
 const old=buildVideoWorkflow({...settings,workflow_version:5},'old');
 assert.equal(old['10'].class_type,'ModelSamplingLTXV');assert.equal(old['12'].inputs.strength,0.75);assert.equal(old['17'].inputs.steps,30);
 const current=buildVideoWorkflow({...settings,workflow_version:6},'new');
 assert.equal(current['10'],undefined);assert.equal(current['12'].inputs.strength,1);
 assert.equal(current['22'].class_type,'LTXVScheduler');assert.equal(current['22'].inputs.steps,20);
 assert.equal(current['23'].inputs.cfg,4);assert.deepEqual(current['23'].inputs.model,['3',0]);
 assert.deepEqual(current['17'].inputs.sigmas,['22',0]);assert.deepEqual(current['22'].inputs.latent,['12',2]);
 assert.equal(current['25'].inputs.sampler_name,'euler_ancestral');
 assert.equal(Object.values(current).some(n=>/audio/i.test(n.class_type)),false);
});

test('Hunyuan FP8 is explicit, retains native resolution and continues with matching precision',()=>{
 for(const mode of ['photo','text']){
  const id=`hunyuan15-${mode}-fp8`,settings={model:id,prompt:'A landscape',width:1280,height:720,frames:49,seed:42,...(mode==='photo'?{referenceImage:'ref.png'}:{})};
  const graph=buildVideoWorkflow(settings,'new');assert.equal(graph['3'].inputs.weight_dtype,'fp8_e4m3fn');assert.equal(graph['17'].inputs.steps,20);
  assert.deepEqual(videoDimensions('16:9',null,id),[1280,720]);
  assert.equal(planVideoSegments(id,10).segments[1].model,'hunyuan15-photo-fp8');
  assert.equal(buildVideoWorkflow({...settings,model:`hunyuan15-${mode}`},'old')['3'].inputs.weight_dtype,'default');
 }
 const info=schemas();info.UNETLoader.input.required.weight_dtype[0]=['default'];
 assert.equal(installedVideoModels(info).some(m=>m.id.endsWith('-fp8')),false);
});


test('new first/last-frame jobs validate ending-photo ownership and persist uploaded anchors',async t=>{
 const f=await fixture(t);
 for(const body of [{model:'wan22-first-last',reference_image_id:7,end_image_id:8},{model:'wan22-fast',reference_image_id:7,end_image_id:7},{model:'wan22-first-last',reference_image_id:7,end_image_id:7,seconds:8}])assert.ok((await f.start(f.request(body))).code>=400);
 assert.equal(f.jobs.size,0);assert.equal(f.prompts.length,0);
 const started=await f.start(f.request({model:'wan22-first-last',reference_image_id:7,end_image_id:7}));assert.equal(started.code,202);assert.equal(started.body.end_image_id,7);assert.equal(f.referenceUploads.length,2);
 const graph=f.prompts[0].prompt;assert.equal(graph['12'].class_type,'WanFirstLastFrameToVideo');assert.deepEqual(graph['12'].inputs.end_image,['2',0]);assert.equal(graph['17'].inputs.steps,4);
 const cfg=JSON.parse(f.jobs.get(started.body.id).config_json);assert.ok(cfg.segments[0].end_input);
});

test('controlled generation validates guide ownership and persists a silent bounded guide for retry',async t=>{
 const f=await fixture(t),guide='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
 for(const body of [{model:'wan22-fun-control',reference_image_id:7},{model:'wan22-fast',reference_image_id:7,control_reference_id:guide},{model:'wan22-fun-control',reference_image_id:7,control_reference_id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb'},{model:'wan22-fun-control',reference_image_id:7,control_reference_id:guide,control_mode:'invalid'}])assert.ok((await f.start(f.request(body))).code>=400);
 assert.equal(f.jobs.size,0);
 const started=await f.start(f.request({model:'wan22-fun-control',reference_image_id:7,control_reference_id:guide,control_mode:'edges'}));assert.equal(started.code,202);
 assert.deepEqual(f.guidePreparations,[{width:832,height:480,fps:16,frames:33}]);
 const graph=f.prompts[0].prompt;assert.equal(graph['3'].inputs.unet_name,'wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors');assert.equal(graph['12'].class_type,'Wan22FunControlToVideo');assert.deepEqual(graph['12'].inputs.control_video,['33',0]);assert.equal(graph['33'].class_type,'Canny');assert.equal(graph['30'].class_type,'LoadVideo');
 assert.ok(JSON.parse(f.jobs.get(started.body.id).config_json).segments[0].control_input);
});

test('experimental paths retain their dedicated conditioning, normalization and sampling schedules',()=>{
 const s={prompt:'Gentle motion',negative_prompt:'flicker',referenceImage:'ref.png',endImage:'end.png',width:832,height:480,frames:49,seed:12};
 const inp=buildVideoWorkflow({...s,model:'wan22-fun-inpaint'},'test');assert.equal(inp['3'].inputs.unet_name,'wan2.2_fun_inpaint_high_noise_14B_fp8_scaled.safetensors');assert.equal(inp['12'].class_type,'WanFunInpaintToVideo');assert.equal(inp['10'].inputs.shift,8);
 for(const model of ['wan21-vace-1.3b','wan21-vace-14b']){const graph=buildVideoWorkflow({...s,endImage:undefined,model},'test');assert.equal(graph['12'].class_type,'WanVaceToVideo');assert.deepEqual(graph['26'].inputs.trim_amount,['12',3]);assert.deepEqual(graph['18'].inputs.samples,['26',0]);assert.equal(graph['17'].inputs.cfg,1);}
 const kand=buildVideoWorkflow({...s,endImage:undefined,model:'kandinsky5-photo'},'test');assert.equal(kand['17'].inputs.steps,50);assert.equal(kand['4'].inputs.type,'kandinsky5');assert.equal(kand['26'].class_type,'ReplaceVideoLatentFrames');assert.equal(kand['27'].class_type,'NormalizeVideoLatentStart');assert.deepEqual(kand['26'].inputs.source,['12',3]);assert.deepEqual(kand['18'].inputs.samples,['27',0]);
 const control=buildVideoWorkflow({...s,endImage:undefined,model:'wan22-fun-control-5b',controlVideo:'guide.mp4',control_mode:'prepared'},'test');assert.equal(control['33'],undefined);assert.deepEqual(control['12'].inputs.control_video,['32',0]);assert.equal(control['17'].inputs.steps,20);
 const models=installedVideoModels(schemas());assert.equal(models.some(m=>/ltx|hunyuan/.test(m.id)),false);assert.equal(models.filter(m=>m.experimental).length,8);assert.equal(models.find(m=>m.id==='wan22-fun-control').karaoke_compatible,false);assert.equal(models.find(m=>m.id==='wan22-fast').benchmark.wall_seconds,104.424);
});
