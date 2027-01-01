const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const { buildGenerationWorkflow } = require('../utils/generationWorkflow');
const { createGenerationController } = require('../controllers/generationController');
const generationModels = require('../public/generation-models');
const nodeSchemas=require('./fixtures/generation-object-info.json');
const schemaReply=url=>({data:{[url.split('/').pop()]:nodeSchemas[url.split('/').pop()]}});

test('text-to-image workflow has no uploaded image or restoration guidance', () => {
  const graph = buildGenerationWorkflow({ prompt: 'A lake at sunrise', width: 1280, height: 720, seed: 123 }, 'job');
  assert.equal(Object.values(graph).some(node => ['LoadImage', 'VAEEncode', 'ReferenceLatent'].includes(node.class_type)), false);
  assert.equal(graph['6'].inputs.text, 'A lake at sunrise');
  assert.deepEqual(graph['12'].inputs, { width: 1280, height: 720, batch_size: 1 });
  assert.deepEqual(graph['14'].inputs.positive, ['6', 0]);
  assert.equal(graph['15'].inputs.noise_seed, 123);
  for (const node of Object.values(graph)) {
    for (const input of Object.values(node.inputs)) if (Array.isArray(input)) assert.ok(graph[input[0]], 'Every linked node exists');
  }
});

test('Qwen text-to-image uses its generation model, text conditioning, and empty latents', () => {
  const graph = buildGenerationWorkflow({ prompt: 'A lake', width: 1024, height: 1024, seed: 7, model: 'qwen' }, 'qwen-job');
  assert.equal(graph['3'].inputs.unet_name, 'qwen_image_fp8_e4m3fn.safetensors');
  assert.equal(graph['4'].inputs.type, 'qwen_image');
  assert.equal(graph['12'].class_type, 'EmptySD3LatentImage');
  assert.equal(graph['6'].inputs.text, 'A lake');
  assert.equal(graph['17'].inputs.seed, 7);
  assert.equal(graph['17'].inputs.steps, 20);
  assert.equal(graph['17'].inputs.cfg, 4);
  assert.equal(graph['17'].inputs.denoise, 1);
  assert.equal(Object.values(graph).some(node => ['LoadImage', 'ReferenceLatent', 'VAEEncode'].includes(node.class_type)), false);
  for (const node of Object.values(graph)) for (const input of Object.values(node.inputs)) if (Array.isArray(input)) assert.ok(graph[input[0]]);
  assert.throws(() => buildGenerationWorkflow({ model: 'invalid' }, 'job'), /Unsupported/);
});

test('both models accept a reference without restoration instructions and honor output dimensions', () => {
  for (const model of ['klein', 'qwen']) {
    const graph = buildGenerationWorkflow({ prompt: 'Move this cabin to a snowy mountain', width: 1280, height: 720, seed: 12, model, referenceImage: 'reference.png' }, 'job');
    assert.equal(graph['1'].inputs.image, 'reference.png');
    assert.ok(Object.values(graph).some(node => node.class_type === 'ReferenceLatent'));
    assert.equal(model === 'klein' ? graph['6'].inputs.text : graph['6'].inputs.prompt, 'Move this cabin to a snowy mountain');
    const latent = graph[model === 'klein' ? '12' : '22'];
    assert.equal(latent.inputs.width, 1280); assert.equal(latent.inputs.height, 720);
    if (model === 'qwen') {
      assert.match(graph['3'].inputs.unet_name, /qwen_image_edit_2511/);
      assert.deepEqual(graph['12'].inputs.latent_image, ['22', 0]);
    }
    for (const node of Object.values(graph)) for (const input of Object.values(node.inputs)) if (Array.isArray(input)) assert.ok(graph[input[0]]);
  }
});

test('Qwen balanced presets are VAE-aligned and reference editing keeps its distinct sampler', () => {
  const definition = generationModels.find(model => model.id === 'qwen');
  for (const [ratio,[width,height]] of Object.entries(definition.sizes)) {
    assert.equal(width % 16,0); assert.equal(height % 16,0);
    assert.ok(width * height >= 1500000);
    const [rw,rh] = ratio.split(':').map(Number);
    assert.ok(Math.abs((width / height) / (rw / rh) - 1) < .015);
    const graph = buildGenerationWorkflow({prompt:'A blue ceramic cup in window light',width,height,seed:123,model:'qwen'},'quality');
    assert.equal(graph['17'].inputs.steps,20); assert.equal(graph['17'].inputs.cfg,4);
    assert.deepEqual(graph['12'].inputs,{width,height,batch_size:1});
    assert.equal(graph['19'].inputs.images[0],'18');
  }
  const reference = buildGenerationWorkflow({prompt:'A blue cup on a wooden table',width:1024,height:1024,seed:123,model:'qwen',referenceImage:'cup.png'},'reference');
  assert.equal(reference['12'].inputs.steps,4); assert.equal(reference['12'].inputs.cfg,1);
  assert.equal(reference['9'].inputs.lora_name,'Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors');
});

function response() { return { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } }; }

test('all curated model workflows connect their nodes for text and reference inputs', () => {
  for (const model of generationModels) for (const referenceImage of [undefined, 'reference.png']) {
    const graph = buildGenerationWorkflow({ prompt: 'A mountain lake', width: 512, height: 512, seed: 123, model: model.id, referenceImage }, 'test');
    assert.equal(graph['19'].class_type, 'SaveImage');
    for (const node of Object.values(graph)) for (const input of Object.values(node.inputs)) if (Array.isArray(input)) assert.ok(graph[input[0]], `${model.id}: link ${input[0]} exists`);
    assert.equal(!!graph['1'], !!referenceImage);
    if (model.family === 'sd15') assert.equal(graph['3'].inputs.ckpt_name, model.checkpoint);
  }
});

test('model inventory filters out incomplete models and caches its server check', async () => {
  let calls = 0;
  const controller = createGenerationController({ db: {}, client: { get: async url => {
    calls++;
    const type = url.split('/').pop();
    const schema=structuredClone(nodeSchemas[type]);
    if(type==='UNETLoader')schema.input.required.unet_name[0]=['qwen_image_fp8_e4m3fn.safetensors'];
    if(type==='CheckpointLoaderSimple')schema.input.required.ckpt_name[0]=['sd3.5_large_fp8_scaled.safetensors'];
    return {data:{[type]:schema}};
  } } });
  const first = response(); await controller.models({}, first);
  assert.deepEqual(first.body.map(model => model.id), ['qwen-quality','qwen']);
  const requestCount = calls;
  const second = response(); await controller.models({}, second);
  assert.equal(calls, requestCount);
});

test('generation saves a new original and version once, preserves ownership, and resumes idempotently', async t => {
  const uploads = await fs.mkdtemp(path.join(os.tmpdir(), 'photo-generation-'));
  t.after(() => fs.rm(uploads, { recursive: true, force: true }));
  const bytes = await sharp({ create: { width: 128, height: 96, channels: 3, background: '#789abc' } }).png().toBuffer();
  const jobs = new Map(); let images = 0, versions = 0, submissions = 0;
  const db = { query: async (sql, args) => {
    if (sql.startsWith('INSERT INTO image_generations')) {
      jobs.set(args[0], { id: args[0], user_id: args[1], request_key: args[2], config_json: args[3], state: 'queued', created_at: new Date() }); return [{}];
    }
    if (sql.includes('COUNT(*)')) return [[{ count: 0 }]];
    if (sql.includes('request_key =')) return [[...jobs.values()].filter(row => row.user_id === args[0] && row.request_key === args[1])];
    return [[...jobs.values()].filter(row => row.id === args[0] && row.user_id === args[1])];
  }, getConnection: async () => ({
    beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    query: async (sql, args) => {
      if (sql.startsWith('SELECT')) return [[jobs.get(args[0])]];
      if (sql.startsWith('INSERT INTO images')) { images++; assert.equal(args[0], 9); return [{ insertId: 42 }]; }
      if (sql.startsWith('INSERT INTO image_versions')) { versions++; assert.equal(JSON.parse(args[2]).generation.prompt, 'A lake at sunrise'); assert.equal(JSON.parse(args[2]).generation.negative_prompt, 'blur, watermarks'); assert.equal(JSON.parse(args[2]).generation.model, 'qwen'); return [{}]; }
      if (sql.startsWith('UPDATE')) { const row = jobs.get(args[1]); row.image_id = args[0]; row.state = 'saved'; return [{}]; }
      throw Error(sql);
    }
  }) };
  const controller = createGenerationController({ db, uploads, client: {
    post: async (_url, body) => { submissions++; assert.equal(body.prompt['3'].inputs.unet_name, 'qwen_image_fp8_e4m3fn.safetensors'); assert.equal(body.prompt['7'].inputs.text, 'blur, watermarks'); return { data: {} }; },
    get: async url => url.startsWith('/object_info/')?schemaReply(url):url === '/view' ? { data: bytes } : { data: { [url.split('/').pop()]: { outputs: { '19': { images: [{ filename: 'result.png' }] } }, status: { completed: true } } } }
  } });
  const body = { prompt: 'A lake at sunrise', negative_prompt: '  blur, watermarks  ', model: 'qwen', aspect_ratio: '4:3', request_key: crypto.randomUUID(), batch_id: crypto.randomUUID(), batch_index: 2 };
  const start = response(); await controller.start({ user: { id: 9 }, body }, start);
  assert.equal(start.code, 202);
  assert.equal(start.body.model, 'qwen');
  assert.deepEqual([start.body.width,start.body.height],[1472,1104]);
  assert.equal(start.body.sampling_profile,'qwen-balanced-20');
  assert.equal(start.body.negative_prompt, 'blur, watermarks');
  assert.equal(start.body.batch_id, body.batch_id);
  assert.equal(start.body.batch_index, 2);
  const again = response(); await controller.start({ user: { id: 9 }, body }, again);
  assert.equal(again.body.id, start.body.id); assert.equal(submissions, 1);
  const req = { user: { id: 9 }, params: { id: start.body.id } };
  const first = response(), concurrent = response();
  await Promise.all([controller.status(req, first), controller.status(req, concurrent)]);
  assert.equal(first.body.state, 'saved'); assert.equal(first.body.image_id, 42);
  const stored = await fs.readFile(path.join(uploads, `generated-${start.body.id}.png`));
  assert.deepEqual(await sharp(stored).raw().toBuffer(), await sharp(bytes).raw().toBuffer(), 'Saving must not add a color wash or blend another image into Qwen output');
  assert.equal(first.body.negative_prompt, 'blur, watermarks');
  assert.equal(images, 1); assert.equal(versions, 1);
  await fs.access(path.join(uploads, `generated-${start.body.id}.png`));
  await fs.access(path.join(uploads, `thumb-generated-${start.body.id}.png`));
  const other = response(); await controller.status({ ...req, user: { id: 10 } }, other);
  assert.equal(other.code, 404);
});

test('generation rejects blank prompts and unsupported aspect ratios before submission', async () => {
  const controller = createGenerationController({ db: {}, client: {} });
  for (const body of [{ prompt: '' }, { prompt: 'Test', aspect_ratio: '__proto__' }, { prompt: 'Test', model: 'invalid' }]) {
    const res = response();
    await controller.start({ user: { id: 9 }, body: { request_key: crypto.randomUUID(), ...body } }, res);
    assert.equal(res.code, 400);
  }
});

test('negative prompts reach every generation model with and without reference photos', () => {
  for (const model of generationModels) for (const referenceImage of [undefined, 'reference.png']) {
    const settings = { prompt: 'A mountain lake', negative_prompt: 'blur, unwanted text, watermarks', width: 512, height: 512, seed: 123, model: model.id, referenceImage };
    const graph = buildGenerationWorkflow(settings, 'negative-test');
    assert.equal(graph['7'].inputs.text ?? graph['7'].inputs.prompt, settings.negative_prompt, model.id);
    const positive = graph['6'].inputs.text ?? graph['6'].inputs.prompt;
    if (model.id === 'klein' || (model.id === 'qwen' && referenceImage) || model.cfg === 1) assert.ok(positive.includes(`Avoid the following: ${settings.negative_prompt}`), model.id);
    else assert.equal(positive, settings.prompt);
    for (const node of Object.values(graph)) for (const input of Object.values(node.inputs)) if (Array.isArray(input)) assert.ok(graph[input[0]], `${model.id}: linked node exists`);
    assert.equal(settings.prompt, 'A mountain lake');
  }
});

test('omitting a negative prompt preserves existing generation defaults', () => {
  for (const model of generationModels) for (const referenceImage of [undefined, 'reference.png']) {
    const settings = { prompt: 'A lake', width: 512, height: 512, seed: 123, model: model.id, referenceImage };
    assert.deepEqual(buildGenerationWorkflow(settings, 'same'), buildGenerationWorkflow({ ...settings, negative_prompt: '' }, 'same'));
    const graph = buildGenerationWorkflow(settings, 'same');
    assert.equal(graph['6'].inputs.text ?? graph['6'].inputs.prompt, 'A lake');
  }
});

test('invalid and oversized negative prompts are rejected before any job is submitted', async () => {
  const controller = createGenerationController({ db: {}, client: {} });
  for (const negative_prompt of ['x'.repeat(2001), { text: 'blur' }, ['blur'], 42]) {
    const res = response();
    await controller.start({ user: { id: 9 }, body: { prompt: 'A lake', negative_prompt, request_key: crypto.randomUUID() } }, res);
    assert.equal(res.code, 400);
    assert.match(res.body.message, /Negative prompt/);
  }
});

test('generation progress is scoped to its job, exposes queue position, and closes after saving', async () => {
  const row = { id: 'owned-job', user_id: 9, state: 'queued', created_at: new Date(), config_json: { prompt: 'A lake' } };
  let running = true, closed = 0, saved = false;
  const controller = createGenerationController({
    db: { query: async (sql, args) => {
      assert.deepEqual(args, ['owned-job', 9]);
      return [[{ ...row, ...(saved ? { state: 'saved', image_id: 42 } : {}) }]];
    } },
    client: { get: async url => ({ data: url.startsWith('/history/') ? {} : {
      queue_running: running ? [[0, 'owned-job']] : [[0, 'another-users-job']],
      queue_pending: running ? [] : [[0, 'another-job'], [1, 'owned-job']]
    } }) },
    trackProgress: id => { assert.equal(id, 'owned-job'); return { ready: Promise.resolve(), state: () => ({ progress: 62.5, status: 'Generating photo (14/20 steps)' }), close: () => { closed++; } }; }
  });
  const req = { user: { id: 9 }, params: { id: 'owned-job' } };
  const active = response(); await controller.status(req, active);
  assert.equal(active.body.progress, 62.5);
  assert.match(active.body.status, /14\/20/);
  running = false;
  const queued = response(); await controller.status(req, queued);
  assert.equal(queued.body.progress, null);
  assert.equal(queued.body.queue_position, 2);
  assert.equal(queued.body.status, 'Queued · position 2');
  saved = true;
  const done = response(); await controller.status(req, done);
  assert.equal(done.body.progress, 100);
  assert.equal(closed, 1);
});

test('history excludes deleted library photos so deletion survives refresh', async () => {
  const controller = createGenerationController({ db: { query: async (sql, args) => {
    assert.match(sql, /state <> 'saved' OR image_id IS NOT NULL/);
    assert.deepEqual(args, [9]); return [[]];
  } }, client: {} });
  const res = response(); await controller.list({ user: { id: 9 } }, res);
  assert.deepEqual(res.body, []);
});

test('reference generation only uploads an owned photo and records its source', async () => {
  const bytes = await sharp({ create: { width: 128, height: 96, channels: 3, background: '#789abc' } }).png().toBuffer();
  let row, submitted;
  const db = { query: async (sql, args) => {
    if (sql.includes('request_key =')) return [[]];
    if (sql.includes('COUNT(*)')) return [[{ count: 0 }]];
    if (sql.startsWith('INSERT')) { row = { id: args[0], user_id: 9, state: 'queued', config_json: args[3] }; return [{}]; }
    return [[row]];
  } };
  const controller = createGenerationController({ db, ownedImages: { get: async (user, image, version) => {
    assert.deepEqual([user, image, version], [9, 42, 'original']);
    return { bytes, name: 'source.png' };
  } }, client: { get:async url=>schemaReply(url),post: async (url, body) => {
    if (url === '/upload/image') return { data: { name: 'remote-reference.png' } };
    submitted = body.prompt; return { data: {} };
  } } });
  const req = { user: { id: 9 }, body: { prompt: 'A snowy cabin', request_key: crypto.randomUUID(), model: 'qwen', reference_image_id: 42 } };
  const res = response(); await controller.start(req, res);
  assert.equal(res.code, 202); assert.equal(res.body.reference_image_id, 42);
  assert.equal(res.body.reference_path, '/uploads/source.png');
  assert.equal(submitted['1'].inputs.image, 'remote-reference.png');
  const denied = createGenerationController({ db, ownedImages: { get: async () => { throw Object.assign(Error('Photo not found'), { status: 404 }); } }, client: { get:async url=>schemaReply(url),post: async () => { throw Error('Must not upload inaccessible photos'); } } });
  const other = response(); await denied.start(req, other);
  assert.equal(other.code, 404);
});
