const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');
const { identityGuard } = require('../utils/comfyuiWorkflow');

test('Qwen final upscaling retains reviewed source colors instead of reintroducing warmth', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-qwen-final-color-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'reviewed.png');
  await sharp({ create: { width: 64, height: 64, channels: 3, background: '#202020' } }).png().toFile(file);
  let generated;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => ({ data: url === '/upload/image' ? { name: 'reviewed.png' } : { prompt_id: body.prompt_id } }),
    get: async () => ({ status: 200, data: generated })
  } });
  const settings = { ai_model: 'qwen', ai_output_size: 1024, ai_color_mode: 'original' };
  const job = { ...await adapter.upscale({ file }, settings), settings };
  assert.ok(job.remote.reference, 'Keep the approved preview as the upscaling color reference');
  assert.equal(job.remote.finalUpscale, true);
  generated = await sharp({ create: { width: job.remote.canvasSize[0], height: job.remote.canvasSize[1], channels: 3, background: '#643c1e' } }).png().toBuffer();
  job.remote.output = { filename: 'upscaled.png' };
  const result = await adapter.download(job);
  const chunks = []; for await (const chunk of result.data) chunks.push(chunk);
  const { data, info } = await sharp(Buffer.concat(chunks)).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1024);
  assert.ok(Math.max(...data.subarray(0, 3)) - Math.min(...data.subarray(0, 3)) <= 1, 'A neutral reviewed image must not become warm after upscaling');
});

test('Qwen high quality preserves the Standard diffusion canvas and upscales its decoded image', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-qwen-quality-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'source.png');
  await sharp({ create: { width: 503, height: 777, channels: 3, background: '#a38164' } }).png().toFile(file);
  const graphs = [];
  let generated;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') return { data: { name: 'quality-input.png' } };
      graphs.push(body.prompt);
      return { data: { prompt_id: body.prompt_id } };
    },
    get: async () => ({ status: 200, data: generated })
  } });
  const settings = { ai_model: 'qwen', ai_seed: 12345, ai_output_size: 1536, ai_color_mode: 'original' };
  await adapter.start({ file }, { ...settings, ai_quality: 'standard' }, 'preview');
  const highSettings = { ...settings, ai_quality: 'high' };
  const job = { ...await adapter.start({ file }, highSettings, 'preview'), settings: highSettings };
  const [standard, high] = graphs;
  assert.deepEqual(high['2'], standard['2'], 'Quality must not enlarge the Qwen diffusion canvas');
  assert.deepEqual(high['12'], standard['12'], 'Seed, sampler and native latent must remain identical');
  assert.equal(high['20'].inputs.model_name, 'RealESRGAN_x2.pth');
  assert.deepEqual(high['21'].inputs.image, ['18', 0]);
  assert.deepEqual(high['19'].inputs.images, ['21', 0]);
  assert.equal(Object.values(high).filter(node => node.class_type === 'KSampler').length, 1);
  generated = await sharp({ create: { width: job.remote.canvasSize[0], height: job.remote.canvasSize[1], channels: 3, background: '#a38164' } }).png().toBuffer();
  job.remote.output = { filename: 'test.png' };
  const result = await adapter.download(job);
  const chunks = []; for await (const chunk of result.data) chunks.push(chunk);
  const metadata = await sharp(Buffer.concat(chunks)).metadata();
  assert.equal(metadata.height, 1536);
  assert.ok(Math.abs(metadata.width / metadata.height - 503 / 777) < 0.002, 'Upscaling must remove canvas padding and preserve the full photo aspect ratio');
});

test('availability probes are bounded, shared and cached; invalid or unreachable services are offline', async () => {
  let calls = 0;
  const adapter = createComfyuiRestoration({ client: { get: async (url, options) => {
    calls++;
    assert.equal(url, '/system_stats'); assert.equal(options.timeout, 5000);
    return { data: { system: { comfyui_version: '0.47.0' } } };
  } } });
  assert.deepEqual(await Promise.all([adapter.available(), adapter.available()]), [true, true]);
  assert.equal(await adapter.available(), true);
  assert.equal(calls, 1);
  const offline = createComfyuiRestoration({ client: { get: async () => { throw new Error('Offline'); } } });
  assert.equal(await offline.available(), false);
  const invalid = createComfyuiRestoration({ client: { get: async () => ({ data: '<html>Cloudflare error</html>' }) } });
  assert.equal(await invalid.available(), false);
});

test('AI health tolerates one brief failure, confirms outages, recovers, and bounds stale health', async () => {
  let time = 1000, healthy = true, calls = 0;
  const adapter = createComfyuiRestoration({ now: () => time, client: { get: async () => {
    calls++;
    if (!healthy) throw new Error('Tunnel timeout');
    return { data: { system: { comfyui_version: '0.47.0' } } };
  } } });
  assert.equal(await adapter.available(), true);
  healthy = false; time += 10001;
  assert.deepEqual(await Promise.all([adapter.available(), adapter.available()]), [true, true]);
  assert.equal(calls, 2, 'Concurrent health probes share one request');
  assert.equal(await adapter.available(), true, 'Grace result is briefly cached');
  time += 3001;
  assert.equal(await adapter.available(), false, 'Repeated failures confirm the PC is offline');
  healthy = true; time += 3001;
  assert.equal(await adapter.available(), true, 'Recovery must restore AI controls');
  healthy = false; time += 30001;
  assert.equal(await adapter.available(), false, 'Old healthy responses cannot keep a powered-off PC online');
});

test('ComfyUI adapter scopes jobs, guides with the source image, and cancels only its own job', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-comfy-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'source.png');
  await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#94765b' } }).png().toFile(file);
  const posts = [];
  let history = {}, queued = [], running = [];
  const client = {
    post: async (url, body) => {
      posts.push([url, body]);
      if (url === '/upload/image') return { data: { name: 'lotus-input.png', subfolder: '' } };
      if (url === '/prompt') {
        // The proxy loses the response after ComfyUI accepted the job.
        queued = [[1, body.prompt_id]];
        throw Object.assign(new Error('Proxy timeout'), { response: { status: 502 } });
      }
      return { data: {} };
    },
    get: async url => ({ data: url === '/queue' ? { queue_running: running, queue_pending: queued } : history })
  };
  const adapter = createComfyuiRestoration({ client });
  const settings = { ai_output_size: 1536, ai_prompt: 'Repair the torn sleeve.', ai_seed: 48765 };
  const created = await adapter.start({ file }, settings, 'preview');
  const job = { ...created, settings, mode: 'preview', created: Date.now() };
  const submitted = posts.find(([url]) => url === '/prompt')[1];
  assert.equal(submitted.prompt_id, job.id);
  assert.equal(posts.filter(([url]) => url === '/prompt').length, 1, 'An ambiguous submission must not be submitted again');
  assert.equal(submitted.prompt['1'].inputs.image, 'lotus-input.png');
  assert.match(submitted.prompt['6'].inputs.text, /Repair the torn sleeve/);
  assert.match(submitted.prompt['6'].inputs.text, /original outfit/);
  assert.ok(submitted.prompt['6'].inputs.text.endsWith(identityGuard), 'Identity instructions must follow custom editing instructions');
  assert.equal(submitted.prompt['2'].inputs.width, 576);
  assert.equal(submitted.prompt['2'].inputs.height, 768);
  assert.equal(submitted.prompt['15'].inputs.noise_seed, 48765);
  queued = [[1, 'someone-else'], [2, job.id]];
  assert.equal((await adapter.status(job)).queue_position, 2);
  queued = []; running = [[1, job.id]];
  assert.equal((await adapter.status(job)).indeterminate, true);
  running = [];
  history = { [job.id]: { status: { completed: true, messages: [] }, outputs: { '19': { images: [
    { filename: `lotus-${job.id}_00001_.png`, subfolder: 'Lotus-Restoration', type: 'output' }
  ] } } } };
  const done = await adapter.status(job);
  assert.equal(done.state, 'done'); assert.equal(done.preview_max_side, 768);
  assert.ok(done.warnings.length);
  history[job.id].outputs['19'].images[0].filename = 'another-person.png';
  await assert.rejects(adapter.status(job), /Invalid AI image response/);
  await adapter.cancel(job);
  assert.equal((await adapter.status(job)).state, 'cancelled');
  assert.ok(posts.some(([url]) => url === `/api/jobs/${job.id}/cancel`));
  assert.ok(!posts.some(([url]) => url === '/interrupt'));
});

test('Qwen uses its own model, encoder and Lightning graph; downloads receive Natural finishing', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-qwen-'));
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'source.png');
  const original = await sharp({ create: { width: 576, height: 768, channels: 3, background: '#a38164' } }).png().toBuffer();
  await fs.writeFile(file, original);
  let graph, uploaded;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') {
        const multipart = body.getBuffer();
        const start = multipart.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        uploaded = await sharp(multipart.subarray(start)).png().toBuffer();
        return { data: { name: 'qwen-input.png' } };
      }
      graph = body.prompt; return { data: { prompt_id: body.prompt_id } };
    },
    get: async (url, options) => {
      assert.equal(url, '/view'); assert.equal(options.responseType, 'arraybuffer');
      return { status: 200, data: uploaded };
    }
  } });
  const settings = { ai_model: 'qwen', ai_seed: 12345, ai_prompt: 'Elderly woman wearing a khăn đóng.' };
  const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
  assert.equal(graph['3'].inputs.unet_name, 'qwen_image_edit_2511_bf16.safetensors');
  assert.equal(graph['3'].inputs.weight_dtype, 'fp8_e4m3fn');
  assert.equal(graph['4'].inputs.type, 'qwen_image');
  assert.equal(graph['5'].inputs.vae_name, 'qwen_image_vae.safetensors');
  assert.match(graph['9'].inputs.lora_name, /2511-Lightning-4steps/);
  assert.equal(graph['12'].inputs.steps, 4);
  assert.equal(graph['12'].inputs.seed, 12345);
  assert.deepEqual(graph['6'].inputs.image1, ['2', 0]);
  assert.equal(graph['6'].inputs.vae, undefined, 'Text encoder must not silently upscale its reference latents');
  assert.equal(graph['7'].inputs.vae, undefined);
  for (const name of ['positive', 'negative']) {
    const method = graph[graph['12'].inputs[name][0]];
    assert.equal(method.class_type, 'FluxKontextMultiReferenceLatentMethod');
    assert.equal(method.inputs.reference_latents_method, 'index_timestep_zero');
    const conditioning = graph[method.inputs.conditioning[0]];
    assert.equal(conditioning.class_type, 'ReferenceLatent');
    assert.deepEqual(conditioning.inputs.latent, graph['12'].inputs.latent_image, 'Reference and output must share the exact same spatial latent');
  }
  assert.match(graph['6'].inputs.prompt, /khăn đóng/);
  assert.match(graph['6'].inputs.prompt, /Do not apply orange tanning/);
  assert.match(graph['6'].inputs.prompt, /Match the source hair pigment, darkness, saturation and highlight placement exactly/);
  assert.match(graph['6'].inputs.prompt, /sole reference for hair appearance/);
  assert.doesNotMatch(graph['6'].inputs.prompt, /silver hair strands/);
  assert.match(graph['6'].inputs.prompt, /Reduce only excessive or artificial wrinkle artifacts/);
  assert.doesNotMatch(graph['6'].inputs.prompt, /Gently soften excessive facial wrinkles/);
  assert.match(graph['6'].inputs.prompt, /reference for skin hue, saturation and local tonal variation/);
  assert.match(graph['6'].inputs.prompt, /without smoothing healthy skin or inventing pores/);
  assert.doesNotMatch(graph['6'].inputs.prompt, /Keep skin softly photographic/);
  assert.ok(graph['6'].inputs.prompt.endsWith(identityGuard));
  assert.deepEqual(graph['19'].inputs.images, ['18', 0]);
  assert.equal(graph['2'].inputs.width, 880);
  assert.equal(graph['2'].inputs.height, 1184);
  job.remote.output = { filename: `lotus-${job.id}_00001_.png`, subfolder: 'Lotus-Restoration', type: 'output' };
  const result = await adapter.download(job);
  const chunks = []; for await (const chunk of result.data) chunks.push(chunk);
  const finished = Buffer.concat(chunks);
  const meta = await sharp(finished).metadata();
  assert.deepEqual([meta.width, meta.height], [576, 768]);
  const pixel = await sharp(finished).raw().toBuffer();
  assert.ok(Math.abs(pixel[0] - pixel[2] - (163 - 100)) <= 1, 'Finishing does not add orange warmth or saturation');
});

test('Natural finishing preserves neutral tones, pixel positions and brightness', async () => {
  const { naturalColor } = require('../utils/restorationColor');
  const input = Buffer.from([0, 0, 0, 128, 128, 128, 255, 255, 255, 163, 129, 100]);
  const source = await sharp(input, { raw: { width: 4, height: 1, channels: 3 } }).png().toBuffer();
  const result = await sharp(await naturalColor(source)).raw().toBuffer({ resolveWithObject: true });
  assert.equal(result.info.width, 4); assert.equal(result.info.height, 1);
  assert.deepEqual(result.data.subarray(0, 9), input.subarray(0, 9), 'Monochrome and endpoints stay unchanged');
  const luma = values => values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  assert.ok(Math.abs(luma(result.data.subarray(9)) - luma(input.subarray(9))) < 1);
  assert.deepEqual(result.data, input, 'Without lost exposure, original chroma and texture stay unchanged');
});

test('older ComfyUI cancellation only dequeues the specific job and never globally interrupts', async () => {
  const posts = [];
  const adapter = createComfyuiRestoration({ client: { post: async (url, body) => {
    posts.push([url, body]);
    if (url.startsWith('/api/jobs/')) throw Object.assign(new Error('Not found'), { response: { status: 404 } });
  } } });
  const job = { remote: { promptId: 'own-job' } };
  await adapter.cancel(job);
  assert.deepEqual(posts[1], ['/queue', { delete: ['own-job'] }]);
  assert.equal(job.remote.cancelled, true);
});

test('wrinkle reduction defaults on and can be disabled in the generated Klein prompt', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-wrinkles-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'portrait.png');
  await sharp({ create: { width: 96, height: 128, channels: 3, background: '#94765b' } }).png().toFile(file);
  const prompts = [];
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') return { data: { name: 'portrait.png', subfolder: '' } };
      if (url === '/prompt') {
        prompts.push(body.prompt['6'].inputs.text);
        return { data: { prompt_id: body.prompt_id } };
      }
      return { data: {} };
    }
  } });
  for (const value of [undefined, false, true]) {
    await adapter.start({ file }, { ai_model: 'klein', ai_output_size: 1024, ai_seed: 42, ai_reduce_wrinkles: value,
      ai_profile: { mode: 'memorial', gender: 'Female', age: 89, ageBasis: 'at-death' } }, 'preview');
  }
  assert.match(prompts[0], /Gently reduce existing facial lines/);
  assert.match(prompts[0], /Add no new skin lines, pores, freckles or grain/);
  assert.match(prompts[0], /Sharpen clothing only/);
  assert.doesNotMatch(prompts[0], /clean, sharp, natural photograph/);
  assert.doesNotMatch(prompts[1], /Gently reduce existing facial lines/);
  assert.match(prompts[1], /clean, sharp, natural photograph/);
  assert.match(prompts[2], /same smoothness, apparent age and soft tonal transitions/);
  assert.doesNotMatch(prompts[2], /orange or bronze tint/);
  assert.match(prompts[2], /Source skin appearance takes priority over sharpening and added detail/);
  assert.match(prompts[2], /neck and arms must remain as smooth as in the source/);
  assert.doesNotMatch(prompts[2], /crosshatching|etched pores|crow's feet|age-appropriate expression lines/);
  for (const prompt of prompts) assert.doesNotMatch(prompt, /"age":89|"ageBasis":"at-death"/);
});

test('only an explicit age in the photograph reaches model profile instructions', () => {
  const { profileInstructions } = require('../utils/restorationProfile');
  assert.equal(profileInstructions({ mode: 'memorial', age: 89, ageBasis: 'at-death' }), '');
  const prompt = profileInstructions({ mode: 'override', age: 35, ageBasis: 'in-photo' });
  assert.match(prompt, /"age":35/);
  assert.match(prompt, /"ageBasis":"in-photo"/);
});
