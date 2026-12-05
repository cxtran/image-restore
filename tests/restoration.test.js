const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { once } = require('events');
const { Readable } = require('stream');
const sharp = require('sharp');
const { createRestorationController } = require('../controllers/restorationController');

async function fixture(t, comfy, protectOriginal = false) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-restoration-'));
  const uploads = path.join(root, 'uploads');
  await fs.mkdir(uploads);
  assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
  t.after(() => fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const image = await sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#a38164' } }).png().toBuffer();
  await fs.writeFile(path.join(uploads, 'source.png'), image);
  const row = { photo: 'source.png', originalPhoto: 'source.png' };
  const versions = new Set();
  const remote = new Map();
  const submissions = [];
  const multiparts = [];
  let writes = 0, failDownload = false, references = 0;
  const db = { query: async (sql, args) => {
    if (sql.includes('AS count')) return [[{ count: references || ([row.photo, row.originalPhoto, ...versions].includes(args[0]) ? 1 : 0) }]];
    if (sql.startsWith('SELECT file_path')) return [[...versions].filter(photo => `/uploads/${photo}` === args[1]).map(photo => ({ file_path: `/uploads/${photo}` }))];
    if (sql.startsWith('SELECT')) return [args[1] === 42 ? [{ photo: row.originalPhoto, current_path: row.photo }] : []];
    if (args[5] !== row.photo) return [{ affectedRows: 0 }];
    row.photo = args[0]; writes += 1;
    return [{ affectedRows: 1 }];
  } };
  const client = {
    post: async (url, form) => {
      if (url.startsWith('/api/cancel/')) {
        remote.get(url.split('/').pop()).state = 'cancelled';
        return { data: { state: 'cancelled' } };
      }
      const chunks = []; form.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      const drained = once(form, 'end'); form.resume(); await drained;
      multiparts.push(Buffer.concat(chunks).toString('latin1'));
      const params = Object.fromEntries(new URL(url, 'http://jetson').searchParams);
      submissions.push(params);
      if (url.startsWith('/api/suggest-mask')) return { data: { mask: `data:image/png;base64,${image.toString('base64')}`, candidates: 0 } };
      const id = crypto.randomUUID();
      let output = sharp(image);
      if (params.preview_max_side) output = output.resize({ width: Number(params.preview_max_side), height: Number(params.preview_max_side), fit: 'inside', withoutEnlargement: true });
      else if (params.target_width) output = output.resize({ width: Number(params.target_width), height: params.target_height ? Number(params.target_height) : undefined, fit: 'inside' });
      remote.set(id, { state: 'done', buffer: await output.toFormat(params.format === 'png' ? 'png' : 'jpeg').toBuffer(),
        stages: params.save_stages === 'true' && params.facefix !== 'none' ? { gfpgan: { path: '/remote/private.png' } } : {},
        timings: { total: 1.2 }, preview_max_side: params.preview_max_side ? Number(params.preview_max_side) : null });
      return { data: { job_id: id } };
    },
    get: async url => {
      const id = url.split('/').pop().split('?')[0], job = remote.get(id);
      assert.ok(job, `Unknown remote job ${id}`);
      if (url.startsWith('/api/download/')) {
        if (failDownload) { failDownload = false; throw new Error('Connection interrupted'); }
        return { status: 200, data: Readable.from(job.buffer) };
      }
      return { data: { state: job.state, status: job.state, progress: 100, stages: job.stages, timings: job.timings, warnings: job.warnings || [], preview_max_side: job.preview_max_side } };
    },
    delete: async url => { remote.delete(url.split('/').pop()); return { data: {} }; }
  };
  const preserved = [];
  const originals = protectOriginal ? require('../utils/photoOriginals').createPhotoOriginals(root) :
    { preserve: async (...args) => preserved.push(args), remove: async () => {} };
  const upscales = [], upscaleImages = new Map();
  const ai = comfy ? {
    available: async () => true, ...comfy,
    upscale: async (input, settings) => {
      upscales.push({ input, settings });
      const id = crypto.randomUUID();
      upscaleImages.set(id, await sharp(input.file).resize(settings.ai_output_size, settings.ai_output_size, { fit: 'inside' }).png().toBuffer());
      return { id, remote: { promptId: id, finalUpscale: true } };
    },
    status: job => upscaleImages.has(job.id) ? { state: 'done', progress: 100 } : comfy.status(job),
    download: job => upscaleImages.has(job.id) ? { status: 200, data: Readable.from(upscaleImages.get(job.id)) } : comfy.download(job)
  } : undefined;
  const dependencies = { db, client, comfy: ai, uploads, historyRoot: path.join(uploads, 'history'), originals,
    persistVersion: (name, imageId, userId, photo, settings, currentPhoto) => db.query('UPDATE test_image', [name, 0, 0, imageId, userId, currentPhoto]) };
  let controller = createRestorationController(dependencies);
  async function call(name, body = {}, userId = 42, jobId, stage, versionId) {
    const req = { user: { id: userId }, params: { id: '7', jobId, stage, versionId }, body };
    const res = { statusCode: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; },
      status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; },
      download(file, name) { this.body = { file, name }; return this; } };
    res.type = value => { res.headers.type = value; return res; };
    res.send = value => { res.body = value; return res; };
    await controller[name](req, res);
    return res;
  }
  const settings = { mode: 'preview', request_key: 'preview-request', resize_enabled: false,
    face_strength: 0, cv_auto: true, cv_auto_strength: 0.35, cv_shadows: 0.2, cv_highlights: -0.15 };
  return { call, settings, submissions, multiparts, uploads, row, versions, remote, preserved, originals, upscales,
    restart: () => { controller = createRestorationController(dependencies); },
    shareSource: () => { references = 1; }, writes: () => writes, interrupt: () => { failDownload = true; } };
}

test('history labels a deduplicated source as Original after it was archived before enhancement', async t => {
  const f = await fixture(t, undefined, true);
  await f.originals.preserve('source.png');
  const preview = await f.call('start', f.settings);
  await f.call('finalize', { jobId: preview.body.jobId });
  const full = await f.call('render', { jobId: preview.body.jobId });
  await f.call('commit', { jobId: full.body.jobId });
  const history = await f.call('history');
  assert.equal(history.statusCode, 200);
  assert.equal(history.body.entries.filter(entry => entry.label === 'Original').length, 1);
});

test('enhancement after a save submits original bytes instead of the latest enhanced version', async t => {
  const f = await fixture(t);
  const original = await fs.readFile(path.join(f.uploads, 'source.png'));
  const preview = await f.call('start', f.settings);
  await f.call('finalize', { jobId: preview.body.jobId });
  const full = await f.call('render', { jobId: preview.body.jobId });
  await f.call('commit', { jobId: full.body.jobId });
  assert.notEqual(f.row.photo, 'source.png');
  const next = await f.call('start', { ...f.settings, request_key: 'next-original-preview', source_photo: 'source.png' });
  assert.equal(next.statusCode, 200);
  assert.equal(next.body.original, 'source.png');
  assert.ok(f.multiparts.at(-1).includes(original.toString('latin1')));
});

test('a selected saved version supplies preview and final input, while unowned sources are rejected', async t => {
  const f = await fixture(t);
  const bytes = await sharp({ create: { width: 640, height: 864, channels: 3, background: '#2255cc' } }).png().toBuffer();
  await fs.writeFile(path.join(f.uploads, 'version-two.png'), bytes);
  f.versions.add('version-two.png');
  const preview = await f.call('start', { ...f.settings, source_photo: 'version-two.png' });
  assert.equal(preview.statusCode, 200);
  assert.equal(preview.body.original, 'version-two.png');
  assert.ok(f.multiparts.at(-1).includes(bytes.toString('latin1')));
  await f.call('finalize', { jobId: preview.body.jobId });
  const full = await f.call('render', { jobId: preview.body.jobId });
  assert.equal(full.statusCode, 200);
  assert.ok(f.multiparts.at(-1).includes(bytes.toString('latin1')));
  assert.equal((await f.call('commit', { jobId: full.body.jobId })).statusCode, 200);
  assert.equal((await f.call('start', { ...f.settings, request_key: 'foreign-source', source_photo: 'foreign.png' })).statusCode, 404);
  assert.equal((await f.call('start', { ...f.settings, request_key: 'path-source', source_photo: '../source.png' })).statusCode, 400);
  const original = await f.call('start', { ...f.settings, request_key: 'default-source' });
  assert.equal(original.body.original, 'source.png');
});

test('color-only strength, original-size master and final appearance survive session recovery without regeneration', async t => {
  const {source,guidance}=await require('./helpers/colorFixture').fixture();
  let generations=0;
  const f=await fixture(t,{start:async()=>{generations++;return{id:crypto.randomUUID(),remote:{}};},status:async()=>({state:'done',progress:100}),download:async()=>({status:200,data:Readable.from(guidance)}),cleanup:async()=>{},cancel:async()=>{}});
  await fs.writeFile(path.join(f.uploads,'source.png'),source);
  const start=await f.call('start',{backend:'comfyui',action:'color_only',mode:'preview'});
  assert.equal(start.statusCode,200);await f.call('finalize',{jobId:start.body.jobId});f.restart();
  assert.equal((await f.call('colorStrength',{jobId:start.body.jobId,color_strength:.4},99)).statusCode,404);
  const adjusted=await f.call('colorStrength',{jobId:start.body.jobId,color_strength:.4});assert.equal(adjusted.statusCode,200,JSON.stringify(adjusted.body));
  const reviewed=await fs.readFile(path.join(f.uploads,adjusted.body.preview));
  const render=await f.call('render',{jobId:adjusted.body.jobId});const final=await f.call('finalize',{jobId:render.body.jobId});
  assert.deepEqual(await fs.readFile(path.join(f.uploads,final.body.preview)),reviewed);
  assert.equal(generations,1);assert.deepEqual(final.body.outputSize,[96,128]);
});

test('standard Color Only recovers its action and original-size master after restart',async t=>{
 const {source,guidance}=await require('./helpers/colorFixture').fixture(),f=await fixture(t);await fs.writeFile(path.join(f.uploads,'source.png'),source);
 const started=await f.call('start',{action:'color_only',mode:'preview',resize_enabled:true,target_width:2400,face_strength:1});assert.equal(started.statusCode,200);const remote=f.remote.get(started.body.jobId);remote.buffer=guidance;
 assert.equal((await f.call('finalize',{jobId:started.body.jobId})).statusCode,200);f.restart();const session=await f.call('session');assert.equal(session.body.session.settings.action,'color_only');assert.ok(session.body.session.choices[0].hasMaster);const adjusted=await f.call('colorStrength',{jobId:started.body.jobId,color_strength:.5});assert.equal(adjusted.statusCode,200);assert.deepEqual((await sharp(path.join(f.uploads,adjusted.body.preview)).metadata()).width,96);
});

test('Color Only strength preserves the selected-area boundary without regeneration',async t=>{
 const {source,guidance}=await require('./helpers/colorFixture').fixture();let calls=0;const f=await fixture(t,{start:async()=>{calls++;return{id:crypto.randomUUID(),remote:{}};},status:async()=>({state:'done',progress:100}),download:async()=>({status:200,data:Readable.from(guidance)}),cleanup:async()=>{},cancel:async()=>{}});await fs.writeFile(path.join(f.uploads,'source.png'),source);
 const patch=await sharp({create:{width:20,height:20,channels:3,background:'white'}}).png().toBuffer(),mask=await sharp({create:{width:96,height:128,channels:3,background:'black'}}).composite([{input:patch,left:20,top:20}]).png().toBuffer();const start=await f.call('start',{backend:'comfyui',action:'color_only',mode:'preview',repair_enabled:true,repair_mask:'data:image/png;base64,'+mask.toString('base64'),region_prompt:'Make the fabric blue'});assert.equal(start.statusCode,200);await f.call('finalize',{jobId:start.body.jobId});const adjusted=await f.call('colorStrength',{jobId:start.body.jobId,color_strength:.3});assert.equal(adjusted.statusCode,200,JSON.stringify(adjusted.body));const result=await sharp(path.join(f.uploads,adjusted.body.preview)).raw().toBuffer(),original=await sharp(source).raw().toBuffer();assert.deepEqual(result.subarray(0,3),original.subarray(0,3));assert.equal(calls,1);
});

test('preview and full-size saving use frozen settings; only full renders can be committed', async t => {
  const f = await fixture(t);
  const start = await f.call('start', f.settings);
  assert.equal(start.statusCode, 200);
  const previewId = start.body.jobId;
  assert.equal(f.submissions[0].preview_max_side, '768');
  const done = await f.call('finalize', { jobId: previewId });
  assert.deepEqual(done.body.outputSize, [576, 768]);
  assert.equal((await f.call('commit', { jobId: previewId })).statusCode, 409);
  assert.equal(f.writes(), 0);
  assert.equal(f.row.photo, 'source.png');
  const render = await f.call('render', { jobId: previewId, cv_auto_strength: 1, preview_max_side: 64 });
  const fullId = render.body.jobId;
  assert.equal(f.submissions[1].preview_max_side, undefined);
  assert.equal(f.submissions[1].cv_auto_strength, '0.35');
  assert.equal(f.submissions[1].cv_shadows, '0.2');
  assert.equal(f.submissions[1].cv_highlights, '-0.15');
  const saved = await f.call('commit', { jobId: fullId });
  assert.equal(saved.statusCode, 200);
  const meta = await sharp(await fs.readFile(path.join(f.uploads, saved.body.photo))).metadata();
  assert.deepEqual([meta.width, meta.height], [1200, 1600]);
  assert.equal(f.preserved[0][2], 'source.png');
  assert.equal(f.writes(), 1);
  assert.equal((await f.call('commit', { jobId: fullId })).statusCode, 200);
  assert.equal(f.writes(), 1);
});

test('offline AI availability respects ownership and does not disable standard restoration', async t => {
  const f = await fixture(t, { available: async () => false });
  const status = await f.call('availability');
  assert.equal(status.statusCode, 200);
  assert.equal(status.body.generative, false);
  assert.equal(status.body.references.supported, false);
  assert.equal(status.headers['Cache-Control'], 'private, no-store');
  assert.equal((await f.call('availability', {}, 99)).statusCode, 404);
  assert.equal((await f.call('start', { backend: 'comfyui', mode: 'preview' })).statusCode, 503);
  assert.equal(f.writes(), 0);
  assert.equal((await f.call('start', f.settings)).statusCode, 200);
  assert.equal(f.submissions.length, 1);
});

test('model noise-protection warnings are retained with the finalized preview', async t => {
  const f = await fixture(t);
  const id = (await f.call('start', { ...f.settings, deblur_strength: .1 })).body.jobId;
  const message = 'Motion deblur used noise protection to avoid grid artifacts.';
  f.remote.get(id).warnings = [message];
  const result = await f.call('finalize', { jobId: id });
  assert.deepEqual(result.body.warnings, [message]);
});

test('generative restoration freezes instructions, requires final review, and keeps ownership and history protection', async t => {
  const submissions = [], remote = new Map();
  const comfy = {
    start: async (input, settings, mode) => {
      submissions.push({ settings, mode });
      const id = crypto.randomUUID();
      const side = mode === 'preview' ? 768 : settings.ai_output_size;
      remote.set(id, await sharp(input.file).resize(side, side, { fit: 'inside' }).png().toBuffer());
      return { id, remote: { promptId: id } };
    },
    status: async () => ({ state: 'done', progress: 100, warnings: ['AI reconstructs details'] }),
    download: async job => ({ status: 200, data: Readable.from(remote.get(job.id)) }),
    cleanup: async () => {}, cancel: async () => {}
  };
  const f = await fixture(t, comfy);
  const request = { ...f.settings, backend: 'comfyui', ai_prompt: 'Repair the jacket.', ai_output_size: 1536, repair_enabled: false };
  assert.equal((await f.call('start', { ...request, ai_prompt: 'x'.repeat(2001) })).statusCode, 422);
  assert.equal((await f.call('start', { ...request, ai_output_size: 8192 })).statusCode, 422);
  for (const ai_model of ['unknown', null, {}, ['qwen']]) {
    assert.equal((await f.call('start', { ...request, ai_model })).statusCode, 422);
  }
  const first = await f.call('start', request);
  assert.equal(first.body.wsUrl, null);
  const id = first.body.jobId;
  assert.equal(submissions[0].settings.ai_model, 'klein', 'Existing clients retain Klein by default');
  assert.equal((await f.call('status', {}, 99, id)).statusCode, 404);
  const small = await f.call('finalize', { jobId: id });
  assert.deepEqual(small.body.outputSize, [576, 768]);
  assert.equal((await f.call('commit', { jobId: id })).statusCode, 409);
  const full = (await f.call('render', { jobId: id, backend: 'jetson', ai_prompt: 'Changed' })).body.jobId;
  assert.equal(submissions.length, 1, 'Final output must reuse the reviewed AI pixels');
  assert.equal(f.submissions.length, 0, 'Generative jobs must not reach Jetson');
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 409, 'Review must precede commit');
  assert.equal(f.writes(), 0);
  const final = await f.call('finalize', { jobId: full });
  assert.deepEqual(final.body.outputSize, [1152, 1536]);
  const expected = await sharp(path.join(f.uploads, small.body.preview)).resize(1152, 1536).png().toBuffer();
  assert.deepEqual(await fs.readFile(path.join(f.uploads, final.body.preview)), expected, 'Final must retain preview colors and geometry');
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal(f.writes(), 1);
  assert.equal(f.preserved[0][2], 'source.png');
  const saved = await sharp(path.join(f.uploads, f.row.photo)).metadata();
  assert.equal(saved.format, 'png');
});

test('Qwen model choice is frozen through preview, final review and commit', async t => {
  const calls = [], images = new Map();
  const f = await fixture(t, {
    start: async (input, settings, mode) => {
      calls.push({ settings, mode });
      const id = crypto.randomUUID();
      images.set(id, await sharp(input.file).resize(576, 768).png().toBuffer());
      return { id, remote: { promptId: id } };
    },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async job => ({ status: 200, data: Readable.from(images.get(job.id)) }),
    cleanup: async () => {}, cancel: async () => {}
  }, true);
  const body = { backend: 'comfyui', mode: 'preview', ai_model: 'qwen', ai_task: 'auto', ai_prompt: 'Add color to this photo.', request_key: 'qwen-choice' };
  const id = (await f.call('start', body)).body.jobId;
  assert.equal((await f.call('start', { ...body, ai_model: 'klein' })).statusCode, 409, 'Idempotency cannot switch models');
  const small = await f.call('finalize', { jobId: id });
  const full = (await f.call('render', { jobId: id, ai_model: 'klein', ai_task: 'restore' })).body.jobId;
  const final = await f.call('finalize', { jobId: full });
  assert.equal(calls.length, 1, 'Preparing the final must not regenerate with either model');
  assert.equal(f.upscales.length, 1, 'Final must run a dedicated AI upscaler');
  assert.equal(f.upscales[0].input.file, path.join(f.uploads, small.body.preview), 'Upscale the approved preview, not the original');
  assert.equal(calls[0].settings.ai_model, 'qwen');
  assert.equal('ai_task' in calls[0].settings, false, 'Retired task values cannot select a color-only pipeline');
  assert.equal(calls[0].settings.ai_prompt, body.ai_prompt);
  assert.equal(Object.isFrozen(calls[0].settings), true);
  assert.deepEqual(await fs.readFile(path.join(f.uploads, final.body.preview)),
    await sharp(path.join(f.uploads, small.body.preview)).resize(1152, 1536).png().toBuffer());
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal(f.writes(), 1);
  const original = await f.originals.find(f.row.photo);
  assert.deepEqual(await fs.readFile(original.path), await sharp({ create: { width: 1200, height: 1600, channels: 3, background: '#a38164' } }).png().toBuffer());
});

test('AI final follows actual preview proportions and colors, independently of source dimensions', async t => {
  const preview = await sharp(Buffer.from('<svg width="576" height="768"><rect width="576" height="768" fill="#bd876a"/><rect x="192" width="192" height="768" fill="#224c85"/></svg>')).png().toBuffer();
  let generations = 0;
  const f = await fixture(t, {
    start: async () => { generations++; const id = crypto.randomUUID(); return { id, remote: { promptId: id } }; },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async () => ({ status: 200, data: Readable.from(preview) }),
    cleanup: async () => {}, cancel: async () => {}
  });
  // This source ratio previously produced a 1136x1536 final after model rounding.
  await sharp({ create: { width: 1184, height: 1600, channels: 3, background: '#eee' } }).png().toFile(path.join(f.uploads, 'source.png'));
  const id = (await f.call('start', { backend: 'comfyui', action: 'restore_color', mode: 'preview', ai_output_size: 1536 })).body.jobId;
  await f.call('finalize', { jobId: id });
  const rendered = await Promise.all([f.call('render', { jobId: id }), f.call('render', { jobId: id })]);
  assert.equal(rendered[0].body.jobId, rendered[1].body.jobId);
  assert.equal(f.upscales.length, 0, 'Klein final must retain conventional resizing without RealESRGAN');
  const final = await f.call('finalize', { jobId: rendered[0].body.jobId });
  assert.deepEqual(final.body.outputSize, [1152, 1536]);
  const pixels = await sharp(path.join(f.uploads, final.body.preview)).raw().toBuffer();
  const sample = (x, y) => [...pixels.subarray((y * 1152 + x) * 3, (y * 1152 + x) * 3 + 3)];
  assert.deepEqual(sample(100, 100), [189, 135, 106]);
  assert.deepEqual(sample(576, 768), [34, 76, 133]);
  assert.equal(generations, 1);
});

test('high quality previews are downsampled masters and final saving reuses exact master bytes for both models', async t => {
  for (const model of ['klein', 'qwen']) {
    const master = await sharp(Buffer.from('<svg width="1536" height="1149"><rect width="100%" height="100%" fill="#ac8065"/><rect width="400" height="700" fill="#254978"/></svg>')).png().toBuffer();
    let generations = 0;
    const f = await fixture(t, {
      start: async (input, settings) => {
        generations++;
        assert.equal(settings.ai_quality, 'high'); assert.equal(settings.ai_model, model);
        const id = crypto.randomUUID(); return { id, remote: { promptId: id } };
      },
      status: async () => ({ state: 'done', progress: 100 }),
      download: async () => ({ status: 200, data: Readable.from(master) }),
      cleanup: async () => {}, cancel: async () => {}
    }, true);
    const original = await fs.readFile(path.join(f.uploads, 'source.png'));
    for (const ai_quality of ['invalid', null, true, {}, ['high']]) {
      assert.equal((await f.call('start', { backend: 'comfyui', ai_quality })).statusCode, 422);
    }
    const body = { backend: 'comfyui', mode: 'preview', ai_model: model, ai_quality: 'high', request_key: 'hq' };
    const id = (await f.call('start', body)).body.jobId;
    assert.equal((await f.call('start', { ...body, ai_quality: 'standard' })).statusCode, 409);
    const small = await f.call('finalize', { jobId: id });
    const expectedPreview = await sharp(master).resize(768, 768, { fit: 'inside', withoutEnlargement: true }).png().toBuffer();
    const actualPreview = await fs.readFile(path.join(f.uploads, small.body.preview));
    assert.equal(actualPreview.equals(expectedPreview), true, 'Preview must be the downsampled master');
    const rendered = await Promise.all([f.call('render', { jobId: id }), f.call('render', { jobId: id })]);
    assert.equal(rendered[0].body.jobId, rendered[1].body.jobId);
    const full = rendered[0].body.jobId;
    assert.equal((await f.call('commit', { jobId: full })).statusCode, 409);
    const final = await f.call('finalize', { jobId: full });
    assert.deepEqual(final.body.outputSize, [1536, 1149]);
    assert.deepEqual(await fs.readFile(path.join(f.uploads, final.body.preview)), master);
    assert.equal(generations, 1); assert.equal(f.upscales.length, 0);
    assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
    assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
    assert.equal(f.writes(), 1);
    assert.deepEqual(await fs.readFile((await f.originals.find(f.row.photo)).path), original);
  }
});

test('AI sessions, accepted jobs and exact masters recover after controller restart with ownership and idempotency intact', async t => {
  const images = new Map(); let generations = 0;
  const f = await fixture(t, {
    start: async (input, settings) => {
      generations++;
      const id = crypto.randomUUID();
      images.set(id, await sharp({ create: { width: 1152, height: 1536, channels: 3, background: settings.ai_seed === 2 ? '#567890' : '#a38164' } }).png().toBuffer());
      return { id, remote: { promptId: id, reference: Buffer.from('reference pixels') } };
    },
    status: async () => ({ state: 'done', progress: 100 }), download: async job => ({ status: 200, data: Readable.from(images.get(job.id)) }),
    cleanup: async () => {}, cancel: async () => {}
  });
  const ids = [];
  for (let i = 0; i < 3; i++) {
    const result = await f.call('start', { backend: 'comfyui', mode: 'preview', ai_model: 'qwen', ai_quality: 'high', ai_seed: i + 1,
      batch_id: 'recover-me', batch_index: i, batch_count: 3, request_key: `recover-${i}` });
    ids.push(result.body.jobId);
    if (i < 2) await f.call('finalize', { jobId: result.body.jobId });
  }
  f.restart();
  assert.equal((await f.call('session', {}, 99)).statusCode, 404);
  const recovered = (await f.call('session')).body.session;
  assert.equal(recovered.count, 3); assert.equal(recovered.choices.length, 3);
  assert.equal(recovered.choices.filter(choice => choice.preview).length, 2);
  assert.deepEqual((await f.call('master', {}, 42, ids[1])).body, images.get(ids[1]));
  assert.equal((await f.call('master', {}, 99, ids[1])).statusCode, 404);
  await f.call('finalize', { jobId: ids[2] });
  assert.equal(generations, 3, 'Accepted jobs must not be regenerated after restart');
  const full = (await f.call('render', { jobId: ids[1] })).body.jobId;
  await f.call('finalize', { jobId: full });
  f.restart();
  assert.equal((await f.call('render', { jobId: ids[1] })).body.jobId, full);
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  f.restart();
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal(f.writes(), 1);
  assert.equal((await f.call('session')).body.session, null, 'A changed current photo invalidates old recovery sessions');
});

test('a rejected replacement does not hide the previous valid choice during session recovery', async t => {
  let generated = 0;
  const image = await sharp({ create: { width: 576, height: 768, channels: 3, background: '#a38164' } }).png().toBuffer();
  const f = await fixture(t, {
    start: async () => { generated++; const id = crypto.randomUUID(); return { id, remote: { promptId: id } }; },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async () => { if (generated > 1) throw Object.assign(new Error('Qwen changed the composition.'), { status: 422 }); return { status: 200, data: Readable.from(image) }; },
    cleanup: async () => {}, cancel: async () => {}
  });
  const body = { backend: 'comfyui', mode: 'preview', batch_id: 'same-batch', batch_index: 0, batch_count: 3 };
  const first = (await f.call('start', { ...body, request_key: 'first' })).body.jobId;
  await f.call('finalize', { jobId: first });
  const second = (await f.call('start', { ...body, request_key: 'replace', ai_seed: 2 })).body.jobId;
  assert.equal((await f.call('finalize', { jobId: second })).statusCode, 422);
  f.restart();
  assert.equal((await f.call('session')).body.session.choices[0].jobId, first);
});

test('maintenance removes only expired unreferenced generated files and protects current photos and unrelated uploads', async t => {
  const f = await fixture(t);
  const stale = new Date(Date.now() - 26 * 60 * 60 * 1000);
  const current = `restored-${crypto.randomUUID()}.png`, abandoned = `restored-${crypto.randomUUID()}.png`;
  for (const file of [current, `thumb-${current}`, abandoned, `thumb-${abandoned}`, 'unrelated-upload.png']) {
    await fs.copyFile(path.join(f.uploads, 'source.png'), path.join(f.uploads, file));
    await fs.utimes(path.join(f.uploads, file), stale, stale);
  }
  f.row.photo = current;
  // maintenance is an internal timer operation, not a public API endpoint.
  const controller = createRestorationController({ db: { query: async (sql, args) => [[{ count: args[0] === current ? 1 : 0 }]] },
    client: {}, comfy: {}, uploads: f.uploads, historyRoot: path.join(f.uploads, 'maintenance-history'), originals: f.originals });
  await controller.maintenance();
  assert.equal(await fs.access(path.join(f.uploads, abandoned)).then(() => true, () => false), false);
  assert.equal(await fs.access(path.join(f.uploads, `thumb-${abandoned}`)).then(() => true, () => false), false);
  for (const file of [current, `thumb-${current}`, 'unrelated-upload.png']) await fs.access(path.join(f.uploads, file));
});

test('cancelling a high quality preview removes its retained master and prevents saving', async t => {
  const master = await sharp({ create: { width: 1024, height: 768, channels: 3, background: '#a38164' } }).png().toBuffer();
  const f = await fixture(t, {
    start: async () => { const id = crypto.randomUUID(); return { id, remote: { promptId: id } }; },
    status: async () => ({ state: 'done', progress: 100 }), download: async () => ({ status: 200, data: Readable.from(master) }),
    cleanup: async () => {}, cancel: async () => {}
  });
  const id = (await f.call('start', { backend: 'comfyui', mode: 'preview', ai_quality: 'high', ai_output_size: 1024 })).body.jobId;
  await f.call('finalize', { jobId: id });
  assert.equal((await fs.readdir(f.uploads)).filter(name => name.startsWith('restored-')).length, 2);
  await f.call('cancel', { jobId: id });
  for (let i = 0; i < 30 && (await fs.readdir(f.uploads)).some(name => name.startsWith('restored-')); i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal((await fs.readdir(f.uploads)).filter(name => name.startsWith('restored-')).length, 0);
  assert.equal((await f.call('render', { jobId: id })).statusCode, 409);
});

test('explicitly keeping an AI preview saves its exact bytes even after a larger render, without new generation', async t => {
  let generations = 0;
  const images = new Map();
  const comfy = {
    start: async (input, settings, mode) => {
      generations++;
      const id = crypto.randomUUID();
      images.set(id, await sharp(input.file).resize(mode === 'preview' ? 768 : 1536, mode === 'preview' ? 768 : 1536, { fit: 'inside' }).png().toBuffer());
      return { id, remote: { promptId: id } };
    },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async job => ({ status: 200, data: Readable.from(images.get(job.id)) }),
    cleanup: async () => {}, cancel: async () => {}
  };
  const f = await fixture(t, comfy);
  const id = (await f.call('start', { mode: 'preview', backend: 'comfyui' })).body.jobId;
  assert.equal((await f.call('commit', { jobId: id, keep_preview: true })).statusCode, 409, 'An unfinalized preview cannot be saved');
  const result = await f.call('finalize', { jobId: id });
  const bytes = await fs.readFile(path.join(f.uploads, result.body.preview));
  assert.equal((await f.call('commit', { jobId: id })).statusCode, 409, 'Preview saving requires an explicit opt-in');
  assert.equal((await f.call('commit', { jobId: id, keep_preview: true }, 99)).statusCode, 404);
  const full = (await f.call('render', { jobId: id })).body.jobId;
  await f.call('finalize', { jobId: full });
  assert.equal(f.writes(), 0);
  const kept = await f.call('commit', { jobId: id, keep_preview: true });
  assert.equal(kept.statusCode, 200);
  assert.deepEqual(await fs.readFile(path.join(f.uploads, kept.body.photo)), bytes);
  const meta = await sharp(path.join(f.uploads, kept.body.photo)).metadata();
  assert.deepEqual([meta.width, meta.height], [576, 768]);
  assert.equal(meta.format, 'png');
  assert.equal(generations, 1);
  assert.equal((await f.call('commit', { jobId: id, keep_preview: true })).statusCode, 200);
  assert.equal(f.writes(), 1);
  assert.equal(f.preserved[0][2], 'source.png');
  assert.ok((await f.call('history')).body.entries.some(entry => entry.label === 'Enhanced (AI preview)'));
  const standard = (await f.call('start', { ...f.settings, request_key: 'standard-after' })).body.jobId;
  await f.call('finalize', { jobId: standard });
  assert.equal((await f.call('commit', { jobId: standard, keep_preview: true })).statusCode, 409);
  const second = (await f.call('start', { mode: 'preview', backend: 'comfyui', request_key: 'cancel-keep' })).body.jobId;
  await f.call('finalize', { jobId: second });
  await f.call('cancel', { jobId: second });
  assert.equal((await f.call('commit', { jobId: second, keep_preview: true })).statusCode, 409);
});

test('original uploaded bytes survive AI preview saving, final saving and ordinary edits with real protected storage', async t => {
  const generated = await sharp({ create: { width: 576, height: 768, channels: 3, background: '#234567' } }).png().toBuffer();
  const f = await fixture(t, {
    start: async () => { const id = crypto.randomUUID(); return { id, remote: { promptId: id } }; },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async () => ({ status: 200, data: Readable.from(generated) }),
    cleanup: async () => {}, cancel: async () => {}
  }, true);
  const uploaded = await sharp({ create: { width: 1800, height: 2400, channels: 3, background: '#ab7856' } }).png().toBuffer();
  await fs.writeFile(path.join(f.uploads, 'upload.png'), uploaded);
  await f.originals.preserve('source.png', 'upload.png');
  for (const keepPreview of [true, false]) {
    const id = (await f.call('start', { mode: 'preview', backend: 'comfyui' })).body.jobId;
    await f.call('finalize', { jobId: id });
    let jobId = id;
    if (!keepPreview) {
      jobId = (await f.call('render', { jobId: id })).body.jobId;
      await f.call('finalize', { jobId });
    }
    assert.equal((await f.call('commit', { jobId, keep_preview: keepPreview })).statusCode, 200);
    const original = await f.originals.find(f.row.photo);
    assert.equal(original.isOriginal, true);
    assert.deepEqual(await fs.readFile(original.path), uploaded);
  }
  await fs.writeFile(path.join(f.uploads, 'crop.png'), generated);
  await fs.writeFile(path.join(f.uploads, 'claimed-original.png'), generated);
  await f.originals.preserve('crop.png', 'claimed-original.png', f.row.photo);
  await f.originals.remove(f.row.photo);
  assert.deepEqual(await fs.readFile((await f.originals.find('crop.png')).path), uploaded);
});

test('three seeded AI options are independent and only the selected preview is enlarged and committed', async t => {
  const seeds = [], images = new Map();
  const f = await fixture(t, {
    start: async (input, settings) => {
      seeds.push(settings.ai_seed);
      const id = crypto.randomUUID();
      images.set(id, await sharp({ create: { width: 576, height: 768, channels: 3,
        background: settings.ai_seed === 101 ? '#ab7856' : '#234567' } }).png().toBuffer());
      return { id, remote: { promptId: id } };
    },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async job => ({ status: 200, data: Readable.from(images.get(job.id)) }),
    cleanup: async () => {}, cancel: async () => {}
  }, true);
  const original = await fs.readFile(path.join(f.uploads, 'source.png'));
  await f.originals.preserve('source.png');
  for (const ai_seed of [-1, 1.5, Number.MAX_SAFE_INTEGER + 1, 'invalid']) {
    assert.equal((await f.call('start', { mode: 'preview', backend: 'comfyui', ai_seed })).statusCode, 422);
  }
  const options = [];
  for (const ai_seed of [100, 101, 102]) {
    const body = { mode: 'preview', backend: 'comfyui', ai_seed, request_key: `option-${ai_seed}` };
    const id = (await f.call('start', body)).body.jobId;
    assert.equal((await f.call('start', body)).body.jobId, id, 'Retry must not generate a duplicate');
    await f.call('finalize', { jobId: id }); options.push(id);
  }
  const selected = options[1];
  const full = (await f.call('render', { jobId: selected }, 42)).body.jobId;
  assert.equal((await f.call('render', { jobId: selected }, 99)).statusCode, 404);
  const result = await f.call('finalize', { jobId: full });
  const expected = await sharp(images.get(selected)).resize(1152, 1536).png().toBuffer();
  assert.deepEqual(await fs.readFile(path.join(f.uploads, result.body.preview)), expected);
  assert.deepEqual(seeds, [100, 101, 102], 'Enlarging a choice must not run AI again');
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal(f.writes(), 1);
  assert.deepEqual(await fs.readFile((await f.originals.find(f.row.photo)).path), original);
});

test('scratch sensitivity is validated and forwarded with source identity checks', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('suggestMask', { source_photo: 'source.png', sensitivity: 2 })).statusCode, 422);
  assert.equal(f.submissions.length, 0);
  const result = await f.call('suggestMask', { source_photo: 'source.png', sensitivity: .75 });
  assert.equal(result.statusCode, 200);
  assert.equal(f.submissions[0].sensitivity, '0.75');
  assert.equal(result.body.source, 'source.png');
  assert.equal((await f.call('suggestMask', { source_photo: 'old.png', sensitivity: .75 })).statusCode, 404);
});

test('standard preview feeds AI without a save; final enlarges the reviewed AI result', async t => {
  const ai = [], images = new Map();
  const comfy = {
    start: async (input, settings, mode) => {
      const bytes = await fs.readFile(input.file), meta = await sharp(bytes).metadata();
      ai.push({ mode, size: [meta.width, meta.height], bytes });
      await new Promise(resolve => setImmediate(resolve));
      const id = crypto.randomUUID();
      images.set(id, await sharp(bytes).resize(mode === 'preview' ? 768 : 1536, mode === 'preview' ? 768 : 1536, { fit: 'inside' }).png().toBuffer());
      return { id, remote: { promptId: id } };
    },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async job => ({ status: 200, data: Readable.from(images.get(job.remote.promptId)) }),
    cleanup: async () => {}, cancel: async () => {}
  };
  const f = await fixture(t, comfy);
  const standard = (await f.call('start', f.settings)).body.jobId;
  const cleaned = await f.call('finalize', { jobId: standard });
  const cleanedBytes = await fs.readFile(path.join(f.uploads, cleaned.body.preview));
  const body = { backend: 'comfyui', mode: 'preview', ai_source_job: standard, ai_prompt: 'Preserve the person.', request_key: 'chain' };
  assert.equal((await f.call('start', { ...body, ai_source_job: 'source.png' })).statusCode, 404);
  assert.equal((await f.call('start', body, 99)).statusCode, 404);
  const chained = await f.call('start', body);
  assert.equal(chained.statusCode, 200);
  const id = chained.body.jobId;
  assert.deepEqual(ai[0].bytes, cleanedBytes);
  assert.equal(f.writes(), 0);
  assert.equal((await f.call('start', body)).body.jobId, id);
  assert.equal(ai.length, 1);
  await f.call('finalize', { jobId: id });
  // Parent preview is no longer required after its bytes have reached ComfyUI.
  await f.call('cancel', { jobId: standard });
  const full = (await f.call('render', { jobId: id, cv_auto_strength: 1 })).body.jobId;
  assert.equal(ai.length, 1, 'Final preparation must not run diffusion again');
  const states = await Promise.all([f.call('status', {}, 42, full), f.call('status', {}, 42, full)]);
  assert.ok(states.every(result => result.body.state === 'done'));
  assert.equal(ai.length, 1, 'Concurrent polling must never regenerate the reviewed image');
  assert.equal(f.submissions.length, 1, 'Do not repeat standard color correction');
  assert.equal(f.writes(), 0);
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 409);
  await f.call('finalize', { jobId: full });
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  assert.equal(f.writes(), 1);
  assert.equal(f.preserved[0][2], 'source.png');
});

test('cancelling an enlarged chained final does not regenerate or update the memorial', async t => {
  let submissions = 0;
  const image = await sharp({ create: { width: 576, height: 768, channels: 3, background: '#aaa' } }).png().toBuffer();
  const comfy = {
    start: async () => { submissions++; const id = crypto.randomUUID(); return { id, remote: { promptId: id } }; },
    status: async () => ({ state: 'done', progress: 100 }),
    download: async () => ({ status: 200, data: Readable.from(image) }),
    cleanup: async () => {}, cancel: async () => {}
  };
  const f = await fixture(t, comfy);
  const standard = (await f.call('start', f.settings)).body.jobId;
  await f.call('finalize', { jobId: standard });
  const ai = (await f.call('start', { backend: 'comfyui', mode: 'preview', ai_source_job: standard })).body.jobId;
  await f.call('finalize', { jobId: ai });
  const full = (await f.call('render', { jobId: ai })).body.jobId;
  assert.equal((await f.call('cancel', { jobId: full })).statusCode, 202);
  assert.equal((await f.call('status', {}, 42, full)).body.state, 'cancelled');
  assert.equal(submissions, 1);
  assert.equal(f.writes(), 0);
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 409);
  assert.equal((await f.call('start', { backend: 'jetson', ai_source_job: standard })).statusCode, 422);
  f.row.photo = 'changed.png';
  await fs.copyFile(path.join(f.uploads, 'source.png'), path.join(f.uploads, 'changed.png'));
  assert.equal((await f.call('start', { backend: 'comfyui', ai_source_job: standard })).statusCode, 409);
});

test('private history survives restart, compares versions and restores earlier bytes without deleting the newer archive', async t => {
  const f = await fixture(t);
  const original = await fs.readFile(path.join(f.uploads, 'source.png'));
  const id = (await f.call('start', { ...f.settings, repair_feather: .005 })).body.jobId;
  await f.call('finalize', { jobId: id });
  const full = (await f.call('render', { jobId: id })).body.jobId;
  assert.equal(f.submissions[1].repair_feather, '.005'.replace(/^\./, '0.'));
  await f.call('commit', { jobId: full });
  const enhanced = f.row.photo;
  f.restart();
  const entries = (await f.call('history')).body.entries;
  assert.equal(entries.length, 2);
  const before = entries.find(entry => entry.label === 'Before enhancement');
  const compared = await f.call('historyImage', {}, 42, undefined, undefined, before.id);
  assert.equal(compared.statusCode, 200); assert.deepEqual(compared.body, original);
  assert.equal((await f.call('historyImage', {}, 99, undefined, undefined, before.id)).statusCode, 404);
  assert.equal((await f.call('historyImage', {}, 42, undefined, undefined, '../bad')).statusCode, 404);
  const restored = await f.call('restoreVersion', { versionId: before.id, source_photo: 'source.png' });
  assert.equal(restored.statusCode, 200, JSON.stringify(restored.body));
  assert.deepEqual(await fs.readFile(path.join(f.uploads, restored.body.photo)), original);
  assert.equal(f.writes(), 2);
  const duplicate = await f.call('restoreVersion', { versionId: before.id, source_photo: 'source.png' });
  assert.equal(duplicate.statusCode, 200); assert.equal(f.writes(), 2);
  assert.equal((await f.call('history')).body.entries.length, 2);
});

test('restoring an EXIF-oriented archive normalizes dimensions and can safely retry', async t => {
  const f = await fixture(t);
  const image = await sharp({ create: { width: 16, height: 24, channels: 3, background: '#a38164' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  await fs.writeFile(path.join(f.uploads, 'rotated.jpg'), image);
  f.row.photo = 'rotated.jpg';
  f.row.originalPhoto = 'rotated.jpg';
  const entry = (await f.call('history')).body.entries[0];
  f.row.photo = 'source.png';
  f.row.originalPhoto = 'source.png';
  const body = { versionId: entry.id, source_photo: 'source.png' };
  const result = await f.call('restoreVersion', body);
  assert.equal(result.statusCode, 200);
  const meta = await sharp(await fs.readFile(path.join(f.uploads, result.body.photo))).metadata();
  assert.deepEqual([meta.width, meta.height], [24, 16]);
  assert.equal((await f.call('restoreVersion', body)).statusCode, 200);
  assert.equal(f.writes(), 1);
});

test('repair masks and deblur strength are validated, sent as multipart and frozen for full renders', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('start', { ...f.settings, repair_enabled: true })).statusCode, 422);
  assert.equal((await f.call('start', { ...f.settings, deblur_strength: 2 })).statusCode, 422);
  const mask = await sharp({ create: { width: 120, height: 160, channels: 3, background: 'black' } })
    .composite([{ input: await sharp({ create: { width: 10, height: 20, channels: 3, background: 'white' } }).png().toBuffer(), left: 30, top: 40 }]).png().toBuffer();
  const dataUrl = `data:image/png;base64,${mask.toString('base64')}`;
  const started = await f.call('start', { ...f.settings, repair_enabled: true, repair_mask: dataUrl, deblur_strength: .35 });
  assert.equal(started.statusCode, 200, JSON.stringify(started.body));
  assert.equal(f.submissions[0].process_order, 'lama,deblur');
  assert.equal(f.submissions[0].repair_mask, undefined);
  assert.equal(f.submissions[0].deblur_strength, '0.35');
  await f.call('finalize', { jobId: started.body.jobId });
  const full = await f.call('render', { jobId: started.body.jobId, repair_mask: 'other', deblur_strength: 1 });
  assert.equal(full.statusCode, 200);
  assert.equal(f.submissions[1].deblur_strength, '0.35');
  const masks = f.multiparts.map(body => body.match(/name="mask"; filename="mask.png"\r\nContent-Type: image\/png\r\n\r\n([\s\S]*?)\r\n--/)[1]);
  assert.equal(masks[0], masks[1]);
  assert.equal((await f.call('start', { ...f.settings, source_photo: 'stale.png' })).statusCode, 404);
  const wrongMask = await sharp({ create: { width: 100, height: 10, channels: 3, background: 'white' } }).png().toBuffer();
  assert.equal((await f.call('start', { ...f.settings, repair_enabled: true, repair_mask: `data:image/png;base64,${wrongMask.toString('base64')}` })).statusCode, 422);
});

test('PNG output and finishing options persist through full rendering and save', async t => {
  const f = await fixture(t);
  const started = await f.call('start', { ...f.settings, format: 'png', post_filter: 'bilateral' });
  const id = started.body.jobId;
  await f.call('finalize', { jobId: id });
  const full = await f.call('render', { jobId: id, format: 'jpg', post_filter: 'unsharp' });
  assert.equal(f.submissions[1].format, 'png');
  assert.equal(f.submissions[1].post_filter, 'bilateral');
  const saved = await f.call('commit', { jobId: full.body.jobId });
  assert.equal(saved.statusCode, 200);
  assert.match(saved.body.photo, /\.png$/);
  const metadata = await sharp(await fs.readFile(path.join(f.uploads, saved.body.photo))).metadata();
  assert.equal(metadata.format, 'png');
});

test('stage downloads survive remote cleanup and enforce ownership and cancellation', async t => {
  const f = await fixture(t);
  const started = await f.call('start', { ...f.settings, face_strength: .2, save_stages: true });
  const id = started.body.jobId;
  const result = await f.call('finalize', { jobId: id });
  assert.deepEqual(result.body.stages, ['gfpgan']);
  assert.equal(result.body.timings.total, 1.2);
  assert.equal(f.remote.has(id), false);
  const stage = await f.call('stage', {}, 42, id, 'gfpgan');
  assert.equal(stage.statusCode, 200);
  assert.ok((await fs.stat(stage.body.file)).size > 0);
  assert.equal((await f.call('stage', {}, 99, id, 'gfpgan')).statusCode, 404);
  assert.equal((await f.call('stage', {}, 42, id, '../final')).statusCode, 404);
  await f.call('cancel', { jobId: id });
  assert.equal((await f.call('stage', {}, 42, id, 'gfpgan')).statusCode, 404);
});

test('unknown formats and finishing filters are rejected before submitting a job', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('start', { ...f.settings, format: '../png' })).statusCode, 422);
  assert.equal((await f.call('start', { ...f.settings, post_filter: 'unknown' })).statusCode, 422);
  assert.equal(f.submissions.length, 0);
});

test('requests are idempotent and interrupted finalization can retry without another model job', async t => {
  const f = await fixture(t);
  const results = await Promise.all([f.call('start', f.settings), f.call('start', f.settings)]);
  assert.equal(results[0].body.jobId, results[1].body.jobId);
  assert.equal(f.submissions.length, 1);
  const id = results[0].body.jobId;
  f.interrupt();
  assert.equal((await f.call('finalize', { jobId: id })).statusCode, 500);
  assert.equal((await f.call('finalize', { jobId: id })).statusCode, 200);
  assert.equal((await f.call('finalize', { jobId: id })).statusCode, 200);
  assert.equal(f.submissions.length, 1);
});

test('ownership, changed-source, cancellation, and settings validation protect saving', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('start', { ...f.settings, cv_shadows: 5 })).statusCode, 422);
  const id = (await f.call('start', f.settings)).body.jobId;
  assert.equal((await f.call('status', {}, 43, id)).statusCode, 404);
  assert.equal((await f.call('cancel', { jobId: id }, 43)).statusCode, 404);
  await f.call('finalize', { jobId: id });
  f.row.photo = 'changed.png';
  await fs.copyFile(path.join(f.uploads, 'source.png'), path.join(f.uploads, 'changed.png'));
  assert.equal((await f.call('render', { jobId: id })).statusCode, 409);
  assert.equal((await f.call('cancel', { jobId: id })).statusCode, 202);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await f.call('status', {}, 42, id)).body.state, 'cancelled');
  assert.equal(f.writes(), 0);
});

test('full renders are idempotent and can be regenerated after failure', async t => {
  const f = await fixture(t);
  const id = (await f.call('start', f.settings)).body.jobId;
  await f.call('finalize', { jobId: id });
  const first = await f.call('render', { jobId: id });
  f.remote.get(first.body.jobId).state = 'error';
  const retried = await Promise.all([f.call('render', { jobId: id }), f.call('render', { jobId: id })]);
  assert.equal(retried[0].statusCode, 200);
  assert.notEqual(retried[0].body.jobId, first.body.jobId);
  assert.equal(retried[0].body.jobId, retried[1].body.jobId);
  assert.equal(f.submissions.length, 3);
  assert.equal(f.writes(), 0);
});

test('cancellation and committing cannot both succeed for the same image', async t => {
  const f = await fixture(t);
  const id = (await f.call('start', f.settings)).body.jobId;
  await f.call('finalize', { jobId: id });
  const full = (await f.call('render', { jobId: id })).body.jobId;
  const [cancelled, committed] = await Promise.all([
    f.call('cancel', { jobId: full }), f.call('commit', { jobId: full })
  ]);
  assert.ok((cancelled.statusCode === 409 && committed.statusCode === 200) ||
    (cancelled.statusCode === 202 && committed.statusCode === 409));
  assert.equal(f.writes(), committed.statusCode === 200 ? 1 : 0);
});

test('saving does not remove an old photo still referenced by another memorial', async t => {
  const f = await fixture(t);
  f.shareSource();
  const id = (await f.call('start', f.settings)).body.jobId;
  await f.call('finalize', { jobId: id });
  const full = (await f.call('render', { jobId: id })).body.jobId;
  assert.equal((await f.call('commit', { jobId: full })).statusCode, 200);
  await fs.access(path.join(f.uploads, 'source.png'));
  assert.equal(f.writes(), 1);
});
