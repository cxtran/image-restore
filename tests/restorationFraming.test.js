const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');

for (const model of ['qwen', 'klein']) {
  test(`${model}: requested aspect ratio survives generation and download without modifying the original`, async t => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'restore-framing-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'source.png');
    const source = await sharp({ create: { width: 480, height: 640, channels: 3, background: '#547a91' } }).png().toBuffer();
    await fs.writeFile(file, source);
    let upload, graph, result;
    let uploads = 0;
    const adapter = createComfyuiRestoration({ client: {
      post: async (url, body) => {
        if (url === '/upload/image') {
          uploads++;
          const data = body.getBuffer(); const offset = data.indexOf(Buffer.from([137,80,78,71,13,10,26,10]));
          upload = await sharp(data.subarray(offset)).png().toBuffer();
          return { data: { name: `input-${uploads}.png` } };
        }
        graph = body.prompt; return { data: { prompt_id: body.prompt_id } };
      },
      get: async () => ({ status: 200, data: result || upload })
    } });
    const settings = { ai_model: model, ai_aspect_ratio: '16:9', ai_output_size: 1536, ai_allow_composition: true, ai_use_guidance: true };
    const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
    assert.deepEqual(job.remote.imageSize, [768, 432]);
    const prompt = graph['6'].inputs.prompt ?? graph['6'].inputs.text;
    assert.match(prompt, /Changes to pose, camera framing and composition are allowed/);
    assert.doesNotMatch(prompt, /same pixel position|These identity requirements take precedence/);
    job.remote.output = {};
    async function download() {
      const response = await adapter.download(job); const chunks = [];
      for await (const chunk of response.data) chunks.push(chunk);
      return sharp(Buffer.concat(chunks)).metadata();
    }
    const meta = await download();
    assert.deepEqual([meta.width, meta.height], [768,432]);
    // A model returning a different valid frame is retained when reframing is allowed.
    result = await sharp({ create: { width: 600, height: 600, channels: 3, background: '#8e6d51' } }).png().toBuffer();
    const alternate = await download();
    assert.equal(alternate.width, alternate.height);
    job.remote.allowComposition = false;
    await assert.rejects(download(), /unexpected image dimensions/);
    await adapter.start({ file }, { ...settings, ai_aspect_ratio: 'original', ai_allow_composition: false }, 'preview');
    assert.equal(uploads, 2, 'A different aspect ratio must not reuse the previous input canvas');
    assert.deepEqual(await fs.readFile(file), source);
  });
}
