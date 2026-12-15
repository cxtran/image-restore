const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');
const { identityGuard, editingGuard } = require('../utils/comfyuiWorkflow');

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
  assert.doesNotMatch(submitted.prompt['6'].inputs.text, /Match the original outfit/);
  assert.ok(!submitted.prompt['6'].inputs.text.includes(identityGuard));
  assert.ok(!submitted.prompt['6'].inputs.text.includes(editingGuard));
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
  assert.ok(Math.abs(pixel[0] - pixel[2] - (163 - 100)) <= 1, 'Natural finish preserves source chroma without extra orange saturation');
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
  assert.equal(result.data[9] - result.data[11], input[9] - input[11]);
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


test('person and area coordinates follow the centered source through every aspect ratio on both models', async t => {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'restore-framing-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const file=path.join(directory,'source.png');
  await sharp({create:{width:400,height:600,channels:3,background:'#789abc'}}).png().toFile(file);
  for(const model of ['klein','qwen'])for(const ratio of ['original','1:1','4:5','3:4','2:3','4:3','3:2','16:9','9:16']){
    let graph;
    const adapter=createComfyuiRestoration({client:{post:async(url,body)=>{
      if(url==='/upload/image')return {data:{name:'input.png'}};
      graph=body.prompt;return {data:{prompt_id:body.prompt_id}};
    }}});
    const rect={x:.1,y:.2,width:.3,height:.4};
    const settings={ai_model:model,ai_aspect_ratio:ratio,ai_allow_composition:true,ai_use_guidance:false,
      generative_mask:'selected',selected_region:rect,region_prompt:'Repair sleeve',people:[{id:'selected-person',rect,clothing:'blue jacket'}]};
    const job=await adapter.start({file},settings,'preview');
    const prompt=graph['6'].inputs.prompt||graph['6'].inputs.text;
    assert.match(prompt,/Follow each selected person through requested pose/);
    assert.match(prompt,/not its final output position/);
    assert.doesNotMatch(prompt,/application will retain source pixels/);
    const region=JSON.parse(prompt.match(/selected-person, rectangle (\{[^}]+\})/)[1]);
    const area=JSON.parse(prompt.match(/reference canvas coordinates: (\{[^}]+\})/)[1]);
    assert.deepEqual(region,area);
    const canvas=job.remote.canvasSize,content=job.remote.contentSize;
    assert.ok(region.x>=0&&region.y>=0&&region.x+region.width<=1&&region.y+region.height<=1);
    if(ratio==='1:1'){
      assert.ok(Math.abs(region.x-(1/6+.1*2/3)*content[0]/canvas[0])<.002);
      assert.ok(Math.abs(region.y-.2*content[1]/canvas[1])<.002);
    }
  }
});


test('Klein uses concise edit prompts for global, person and area instructions while retaining restoration defaults otherwise',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'klein-edit-prompt-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const file=path.join(directory,'source.png');
  await sharp({create:{width:400,height:600,channels:3,background:'#789abc'}}).png().toFile(file);
  let graph;
  const adapter=createComfyuiRestoration({client:{post:async(url,body)=>{
    if(url==='/upload/image')return {data:{name:'source.png'}};
    graph=body.prompt;return {data:{prompt_id:body.prompt_id}};
  }}});
  for(const variant of [
    {ai_prompt:'Change the jacket to blue.'},
    {people:[{id:'left',rect:{x:.1,y:.1,width:.4,height:.6},clothing:'Blue jacket'}]},
    {generative_mask:'selected',selected_region:{x:.1,y:.1,width:.3,height:.3},region_prompt:'Change the jacket to blue.'}
  ]){
    await adapter.start({file},{ai_model:'klein',...variant},'preview');
    const text=graph['6'].inputs.text;
    assert.match(text,/jacket/i);
    assert.match(text,/Make the requested changes clearly visible/);
    assert.match(text,/Restore this old photograph into a clean, sharp, natural photograph/);
    assert.match(text,/Improve clarity and balanced lighting gently/);
    assert.match(text,/Use the source photograph as the reference for fine detail/);
    assert.match(text,/facial proportions, expression, hair texture, fabric weave/);
    assert.match(text,/Restore photographic damage separately from healthy texture/);
    assert.match(text,/Explicit user edits override these restoration preferences/);
    assert.doesNotMatch(text,/microcontrast|luminous midtones|dimensional lighting/);
    assert.doesNotMatch(text,/Match the original outfit|Do not replace or redesign|requirements take precedence/);
    assert.ok(!text.includes(editingGuard));
  }
  await adapter.start({file},{ai_model:'klein'},'preview');
  assert.match(graph['6'].inputs.text,/Restore this old photograph/);
  assert.match(graph['6'].inputs.text,/Improve clarity and balanced lighting gently/);
  await adapter.start({file},{ai_model:'klein',ai_allow_composition:true},'preview');
  assert.match(graph['6'].inputs.text,/clean, sharp, natural photograph/);
  assert.match(graph['6'].inputs.text,/Keep realistic skin texture/);
  assert.doesNotMatch(graph['6'].inputs.text,/original outfit|Do not beautify/);
  assert.ok(!graph['6'].inputs.text.includes(identityGuard));
  await adapter.start({file},{ai_model:'klein',ai_prompt:'Change the jacket to blue.',ai_use_guidance:false},'preview');
  assert.doesNotMatch(graph['6'].inputs.text,/Restore this old photograph|microcontrast/);
  assert.match(graph['6'].inputs.text,/Change the jacket to blue/);
});
