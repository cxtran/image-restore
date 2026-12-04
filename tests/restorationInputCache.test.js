const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const sharp = require('sharp');
const { createInputCache } = require('../utils/restorationInputCache');
const { createComfyuiRestoration } = require('../utils/comfyuiRestoration');
const value = (name, size = 2) => ({ name, normalized: { data: Buffer.alloc(size) } });

test('prepared inputs share in-flight work, expire, and recover after failed preparation', async () => {
  let time = 0, calls = 0, release;
  const cache = createInputCache({ now: () => time, ttlMs: 100 });
  const prepare = () => { calls++; return new Promise(resolve => { release = resolve; }); };
  const first = cache.get('source', prepare), second = cache.get('source', prepare);
  await Promise.resolve();
  assert.equal(calls, 1); assert.equal(first, second);
  const initial = value('first'); release(initial);
  assert.equal(await first, initial);
  assert.equal(await cache.get('source', () => { throw new Error('Cache missed'); }), initial);
  time = 101;
  const refreshed = await cache.get('source', () => value('new'));
  assert.notEqual(refreshed, initial);
  cache.invalidate('source', initial);
  assert.equal(await cache.get('source', () => { throw new Error('Stale invalidation removed current entry'); }), refreshed);
  await assert.rejects(cache.get('failure', () => { throw new Error('Upload failed'); }), /Upload failed/);
  assert.equal((await cache.get('failure', () => value('recovered'))).name, 'recovered');
});

test('input cache bounds entry count and bytes and evicts the least recently used entry', async () => {
  const cache = createInputCache({ maxEntries: 2, maxBytes: 4 });
  const a = await cache.get('a', () => value('a'));
  await cache.get('b', () => value('b'));
  assert.equal(await cache.get('a', () => { throw new Error('Unexpected miss'); }), a);
  await cache.get('c', () => value('c'));
  assert.equal((await cache.get('b', () => value('b again'))).name, 'b again');
  await cache.get('large', () => value('large', 10));
  assert.equal((await cache.get('large', () => value('not retained', 2))).name, 'not retained');
});

async function fixture(t, missing = false) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-input-cache-'));
  assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'source.png');
  await sharp({ create: { width: 576, height: 768, channels: 3, background: '#a38164' } }).png().toFile(file);
  let uploads = 0, reject = false, time = 0;
  const prompts = [], posts = [];
  const adapter = createComfyuiRestoration({ now: () => time, client: {
    post: async (url, body) => {
      posts.push([url, body]);
      if (url === '/upload/image') return { data: { name: `input-${++uploads}.png` } };
      if (url === '/prompt') {
        prompts.push(structuredClone(body));
        if (missing && reject) {
          reject = false;
          throw Object.assign(new Error('Missing cached input'), { response: { status: 400, data: { node_errors: {
            '1': { errors: [{ message: 'Custom validation failed', details: `Invalid image file: ${body.prompt['1'].inputs.image}` }] }
          } } } });
        }
        return { data: { prompt_id: body.prompt_id } };
      }
      return { data: {} };
    }
  } });
  return { adapter, file, prompts, posts, uploads: () => uploads, reject: () => { reject = true; }, expire: () => { time += 11 * 60 * 1000; } };
}

test('three variations reuse input, keep separate jobs, and cannot reuse modified source pixels', async t => {
  const f = await fixture(t);
  const settings = { ai_model: 'qwen', ai_prompt: '' };
  const jobs = await Promise.all([1, 2, 3].map(ai_seed => f.adapter.start({ file: f.file }, { ...settings, ai_seed }, 'preview')));
  assert.equal(f.uploads(), 1);
  assert.equal(new Set(jobs.map(job => job.id)).size, 3);
  assert.equal(new Set(f.prompts.map(p => p.prompt['1'].inputs.image)).size, 1);
  assert.equal(new Set(f.prompts.map(p => p.prompt['19'].inputs.filename_prefix)).size, 3);
    assert.equal(f.prompts[0].prompt['7'].class_type, 'TextEncodeQwenImageEditPlus');
    assert.equal(f.prompts[0].prompt['7'].inputs.prompt, '');
  assert.equal(f.prompts[0].prompt['12'].inputs.cfg, 1);
  const reference = jobs[1].remote.reference;
  await f.adapter.cancel(jobs[0]); await f.adapter.cleanup(jobs[0]);
  assert.equal(jobs[1].remote.reference, reference, 'Cancelling one choice cannot invalidate another input');
  await f.adapter.start({ file: f.file }, { ...settings, ai_prompt: 'Add color' }, 'preview');
  assert.equal(f.uploads(), 1, 'Prompt changes retain only the image cache, not text conditioning');
  await sharp({ create: { width: 576, height: 768, channels: 3, background: '#345678' } }).png().toFile(f.file);
  await f.adapter.start({ file: f.file }, settings, 'preview'); assert.equal(f.uploads(), 2);
  await f.adapter.start({ file: f.file }, { ai_model: 'klein' }, 'preview'); assert.equal(f.uploads(), 3);
  f.expire(); await f.adapter.start({ file: f.file }, settings, 'preview'); assert.equal(f.uploads(), 4);
});

test('a confirmed missing cached input is reuploaded once without duplicating an accepted job', async t => {
  const f = await fixture(t, true), settings = { ai_model: 'qwen' };
  await f.adapter.start({ file: f.file }, settings, 'preview');
  f.reject(); const result = await f.adapter.start({ file: f.file }, settings, 'preview');
  assert.equal(f.uploads(), 2);
  const attempts = f.prompts.filter(p => p.prompt_id === result.id);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].prompt['1'].inputs.image, 'input-1.png');
  assert.equal(attempts[1].prompt['1'].inputs.image, 'input-2.png');
  await f.adapter.start({ file: f.file }, settings, 'preview');
  assert.equal(f.uploads(), 2);
});
