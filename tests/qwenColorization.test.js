const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const sharp = require('sharp');
const { requestsColorization, requestsMonochrome } = require('../utils/restorationIntent');
const { buildWorkflow } = require('../utils/comfyuiWorkflow');
const { hasColor, resolveColorMode, preserveOutputColor } = require('../utils/restorationColor');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');

test('Klein Color rebuilds faded color photos while Original and Monochrome retain their distinct instructions', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-klein-color-choice-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'faded.png');
  await sharp({ create: { width: 300, height: 400, channels: 3, background: '#648246' } }).png().toFile(file);
  let graph, generated;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') return { data: { name: 'faded-klein.png' } };
      graph = body.prompt;
      return { data: { prompt_id: body.prompt_id } };
    },
    get: async () => ({ status: 200, data: generated })
  } });
  for (const [selection, expected] of [['original', 'color'], ['color', 'colorize'], ['monochrome', 'monochrome']]) {
    const settings = { ai_model: 'klein', ai_color_mode: selection, ai_output_size: 1024, ai_prompt: 'Preserve the old faded colors.' };
    const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
    assert.equal(job.remote.colorMode, expected);
    const prompt = graph['6'].inputs.text;
    if (selection === 'color') {
      assert.match(prompt, /Rebuild natural photographic colors/);
      assert.match(prompt, /Remove faded, green, yellow and sepia scan discoloration/);
      assert.match(prompt, /selected output color mode is required and overrides conflicting color requests/);
      assert.doesNotMatch(prompt, /Preserve the original colors or black-and-white appearance/);
    } else if (selection === 'original') assert.match(prompt, /preserving its existing colors/);
    else assert.match(prompt, /Keep the entire restored output monochrome/);
    generated = await sharp({ create: { width: job.remote.canvasSize[0], height: job.remote.canvasSize[1], channels: 3, background: '#b49687' } }).png().toBuffer();
    job.remote.output = { filename: 'klein.png' };
    const result = await adapter.download(job), chunks = [];
    for await (const chunk of result.data) chunks.push(chunk);
    const pixels = await sharp(Buffer.concat(chunks)).raw().toBuffer();
    if (selection === 'monochrome') assert.equal(pixels[0], pixels[2]);
    else assert.deepEqual([...pixels.subarray(0, 3)], [180, 150, 135], 'Klein retains generated pixels without Qwen finishing');
  }
});

test('Qwen Color rebuilds an already colored faded scan without copying its cast; As original retains source colors', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-qwen-color-choice-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'faded.png');
  await sharp({ create: { width: 300, height: 400, channels: 3, background: { r: 100, g: 130, b: 70 } } }).png().toFile(file);
  let graph, generated;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') return { data: { name: 'faded.png' } };
      graph = body.prompt;
      return { data: { prompt_id: body.prompt_id } };
    },
    get: async () => ({ status: 200, data: generated })
  } });
  for (const [selection, quality] of [['original', 'standard'], ['color', 'standard'], ['color', 'high']]) {
    const settings = { ai_model: 'qwen', ai_color_mode: selection, ai_quality: quality, ai_output_size: 1024 };
    const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
    assert.equal(job.remote.colorMode, selection === 'color' ? 'colorize' : 'color');
    if (selection === 'color') {
      assert.match(graph['6'].inputs.prompt, /Remove faded, green, yellow and sepia scan discoloration/);
      assert.match(graph['6'].inputs.prompt, /Restore the photograph AND add natural photographic color/);
      assert.doesNotMatch(graph['6'].inputs.prompt, /Use the existing color photograph as the reference for skin hue/);
    }
    generated = await sharp({ create: { width: job.remote.canvasSize[0], height: job.remote.canvasSize[1], channels: 3, background: { r: 180, g: 150, b: 135 } } }).png().toBuffer();
    job.remote.output = { filename: 'generated.png' };
    const result = await adapter.download(job), chunks = [];
    for await (const chunk of result.data) chunks.push(chunk);
    const pixels = await sharp(Buffer.concat(chunks)).raw().toBuffer();
    assert.ok(Math.abs((pixels[0] - pixels[1]) - (selection === 'color' ? 30 : -30)) <= 1,
      'Color must retain generated natural colors; only As original copies source chroma');
  }
});

test('colorization finish avoids extra warmth and limits recovery of lost exposure', async () => {
  const { naturalColor } = require('../utils/restorationColor');
  const image = rgb => sharp({ create: { width: 8, height: 8, channels: 3, background: { r: rgb[0], g: rgb[1], b: rgb[2] } } }).png().toBuffer();
  const source = await image([110, 80, 60]);
  const brightReference = await image([180, 180, 180]);
  const plain = await sharp(await naturalColor(source, { colorize: true })).raw().toBuffer();
  assert.deepEqual([...plain.subarray(0, 3)], [110, 80, 60], 'No saturation boost or added orange cast');
  const lifted = await sharp(await naturalColor(source, { colorize: true, reference: brightReference })).raw().toBuffer();
  const luma = rgb => rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  assert.ok(luma(lifted) > luma(plain));
  assert.ok(luma(lifted) <= luma(plain) * 1.25 + 1, 'Exposure recovery is bounded');
  assert.equal(lifted[0] - lifted[2], plain[0] - plain[2], 'Brightness recovery does not increase warm chroma');
  const darkReference = await image([45, 45, 45]);
  const unchanged = await sharp(await naturalColor(source, { colorize: true, reference: darkReference })).raw().toBuffer();
  assert.deepEqual(unchanged, plain, 'A dark source does not trigger brightening or darkening');
});

test('ordinary Qwen restoration recovers dim midtones without brightening a dark source', async () => {
  const { naturalColor } = require('../utils/restorationColor');
  const image = level => sharp({ create: { width: 8, height: 8, channels: 3, background: { r: level, g: level, b: level } } }).png().toBuffer();
  const generated = await image(100);
  const recovered = await sharp(await naturalColor(generated, { reference: await image(150) })).raw().toBuffer();
  assert.deepEqual([...recovered.subarray(0, 3)], [125, 125, 125], 'Bounded recovery keeps monochrome neutral');
  const unchanged = await sharp(await naturalColor(generated, { reference: await image(60) })).raw().toBuffer();
  assert.deepEqual([...unchanged.subarray(0, 3)], [100, 100, 100]);
  const white = await sharp(await naturalColor(await image(255), { reference: await image(150) })).raw().toBuffer();
  assert.deepEqual([...white.subarray(0, 3)], [255, 255, 255]);
});

test('color requests change color intent without selecting a separate task', () => {
  for (const prompt of ['Add color to this photo.', 'Restore and add some natural colors', 'Colourise this family photo', 'Colorize it', 'Do not crop. Add colour.', 'Tô màu ảnh này']) assert.equal(requestsColorization(prompt), true, prompt);
  for (const prompt of ['', 'Restore this photo', 'Preserve the original colors', 'Fix the color cast', 'Do not add color', "Don't colorize this photo", 'Không tô màu ảnh này']) assert.equal(requestsColorization(prompt), false, prompt);
  assert.equal(requestsMonochrome('Keep this photo black and white'), true);
  assert.equal(requestsMonochrome('Do not make it black and white'), false);
});

test('all Qwen requests use restoration and share the same correctly sized reference latent', () => {
  for (const options of [{}, { task: 'colorize' }, { task: 'restore' }]) {
    const graph = buildWorkflow('family.png', { model: 'qwen', ...options });
    assert.ok(graph['9']); assert.equal(graph['12'].inputs.steps, 4);
    assert.equal(graph['12'].inputs.denoise, 1);
    assert.equal(graph['6'].inputs.vae, undefined);
    assert.equal(graph['7'].inputs.vae, undefined);
    for (const name of ['positive', 'negative']) {
      const method = graph[graph['12'].inputs[name][0]];
      assert.equal(method.inputs.reference_latents_method, 'index_timestep_zero');
      const reference = graph[method.inputs.conditioning[0]];
      assert.equal(reference.class_type, 'ReferenceLatent');
      assert.deepEqual(reference.inputs.latent, graph['12'].inputs.latent_image);
    }
  }
});

test('source colors are preserved by default and prompts can request colorization or monochrome', async () => {
  const mono = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#777' } }).png().toBuffer();
  const color = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#a38164' } }).png().toBuffer();
  assert.equal(await hasColor(mono), false); assert.equal(await hasColor(color), true);
  assert.equal(await resolveColorMode(mono, ''), 'monochrome');
  assert.equal(await resolveColorMode(color, ''), 'color');
  assert.equal(await resolveColorMode(mono, 'Restore and add color'), 'colorize');
  assert.equal(await resolveColorMode(color, 'Keep it black and white'), 'monochrome');
  assert.equal(await resolveColorMode(mono, "Don't add color"), 'monochrome');
  const restored = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#bbb' } }).png().toBuffer();
  const output = await sharp(await preserveOutputColor(restored, 'monochrome')).raw().toBuffer();
  assert.ok(output[0] > 150, 'Keep restored brightness/detail instead of copying original luminance');
  assert.equal(output[0], output[1]); assert.equal(output[1], output[2]);
  assert.deepEqual(await preserveOutputColor(color, 'color'), color);
  await assert.rejects(preserveOutputColor(mono, 'colorize'), /did not add color/);
  await assert.rejects(preserveOutputColor(mono, 'color'), /removed the photo colors/);
});

test('706x528 Qwen color preview uses a native 1 MP canvas, then returns the entire source frame at 706x528', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-colorize-'));
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = await sharp(Buffer.from('<svg width="706" height="528"><rect width="706" height="528" fill="#999"/><rect x="60" y="80" width="160" height="400" fill="#444"/></svg>')).png().toBuffer();
  const file = path.join(directory, 'source.png'); await fs.writeFile(file, source);
  let graph, generated;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') {
        const multipart = body.getBuffer();
        const start = multipart.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        generated = await sharp(multipart.subarray(start)).tint('#a38164').png().toBuffer();
        return { data: { name: 'colorize-source.png' } };
      }
      graph = body.prompt; return { data: { prompt_id: body.prompt_id } };
    },
    get: async () => ({ status: 200, data: generated })
  } });
  const settings = { ai_model: 'qwen', ai_prompt: 'Add color to this photo' };
  const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
  assert.deepEqual([graph['2'].inputs.width, graph['2'].inputs.height], [1200, 880]);
  assert.deepEqual(job.remote.imageSize, [706, 528]);
  assert.deepEqual(job.remote.contentSize, [1177, 880]);
  assert.equal(graph['12'].inputs.steps, 4);
  assert.ok(graph['9'], 'Restoration always uses the four-step workflow');
  assert.match(graph['6'].inputs.prompt, /Restore the photograph AND add natural photographic color/);
  assert.match(graph['6'].inputs.prompt, /Clean and sharpen the existing clothing/);
  job.remote.output = { filename: `lotus-${job.id}_00001_.png`, subfolder: 'Lotus-Restoration', type: 'output' };
  const result = await adapter.download(job), chunks = [];
  for await (const chunk of result.data) chunks.push(chunk);
  const meta = await sharp(Buffer.concat(chunks)).metadata();
  assert.deepEqual([meta.width, meta.height], [706, 528]);
  assert.deepEqual(await fs.readFile(file), source);
});

test('Qwen Restore rejects a reframed result even when image dimensions are unchanged', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-restore-frame-'));
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = await sharp(Buffer.from('<svg width="706" height="528"><rect width="706" height="528" fill="#ddd"/><rect x="20" y="10" width="240" height="500" fill="#222"/></svg>')).png().toBuffer();
  const file = path.join(directory, 'source.png'); await fs.writeFile(file, source);
  let moved;
  const adapter = createComfyuiRestoration({ client: {
    post: async (url, body) => {
      if (url === '/upload/image') {
        const multipart = body.getBuffer();
        const start = multipart.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
        moved = await sharp(multipart.subarray(start)).flop().png().toBuffer();
        return { data: { name: 'restore-source.png' } };
      }
      assert.match(body.prompt['6'].inputs.prompt, /paper border and margins/);
      return { data: { prompt_id: body.prompt_id } };
    },
    get: async () => ({ status: 200, data: moved })
  } });
  const settings = { ai_model: 'qwen', ai_prompt: '' };
  const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
  job.remote.output = { filename: `lotus-${job.id}_00001_.png`, subfolder: 'Lotus-Restoration', type: 'output' };
  await assert.rejects(adapter.download(job), /changed the composition/);
  assert.deepEqual(await fs.readFile(file), source);
});
