const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');

test('high quality generates at the selected size with aligned references for both models and separate cached inputs', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-hq-canvas-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'source.png');
  await sharp({ create: { width: 706, height: 528, channels: 3, background: '#999' } }).png().toFile(file);
  for (const model of ['klein', 'qwen']) {
    let upload, graph, uploads = 0;
    const adapter = createComfyuiRestoration({ client: {
      post: async (url, body) => {
        if (url === '/upload/image') {
          uploads++;
          const multipart = body.getBuffer();
          const offset = multipart.indexOf(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
          upload = await sharp(multipart.subarray(offset)).png().toBuffer();
          return { data: { name: `input-${uploads}.png` } };
        }
        graph = body.prompt; return { data: { prompt_id: body.prompt_id } };
      },
      get: async () => ({ status: 200, data: upload })
    } });
    for (const ai_output_size of [1024, 1536]) {
      const settings = { ai_model: model, ai_quality: 'high', ai_output_size };
      const job = { ...await adapter.start({ file }, settings, 'preview'), settings };
      const expected = await sharp(file).resize(ai_output_size, ai_output_size, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true });
      const canvas = await sharp(upload).metadata();
      assert.equal(Math.max(...job.remote.imageSize), ai_output_size);
      assert.deepEqual(job.remote.imageSize, [expected.info.width, expected.info.height]);
      assert.equal(canvas.width, Math.ceil(expected.info.width / 16) * 16);
      assert.equal(canvas.height, Math.ceil(expected.info.height / 16) * 16);
      assert.deepEqual([graph['2'].inputs.width, graph['2'].inputs.height], [canvas.width, canvas.height]);
      assert.equal(graph['3'].class_type, 'UNETLoader', 'Generate detail with the selected model, not an upscaler');
      job.remote.output = {};
      const result = await adapter.download(job), chunks = [];
      for await (const chunk of result.data) chunks.push(chunk);
      const meta = await sharp(Buffer.concat(chunks)).metadata();
      assert.deepEqual([meta.width, meta.height], job.remote.imageSize);
      const count = uploads;
      await adapter.start({ file }, settings, 'preview');
      assert.equal(uploads, count, 'Variations reuse high-resolution inputs');
    }
    const count = uploads;
    await adapter.start({ file }, { ai_model: model, ai_output_size: 1536, ai_quality: 'standard' }, 'preview');
    assert.equal(uploads, count + 1, 'Standard previews cannot reuse a high-quality canvas');
  }
});
