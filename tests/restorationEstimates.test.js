const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { createRestorationEstimates } = require('../utils/restorationEstimates');

test('estimates learn from persisted similar jobs, account for the queue and handle overruns', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-estimates-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'times.json');
  let estimates = createRestorationEstimates(file); await estimates.ready;
  const job = { mode: 'full', settings: { _source_width: 1000, _source_height: 1000, process_order: 'deblur' } };
  assert.equal(estimates.estimate(job, { state: 'queued', queue_position: 2 }).confidence, 'learning');
  for (let index = 0; index < 3; index++) await estimates.record({ input_size: [1000, 1000], timings: { deblur: 5, processing: 6 } });
  estimates = createRestorationEstimates(file); await estimates.ready;
  const queued = estimates.estimate(job, { state: 'queued', queue_position: 2 });
  assert.equal(queued.confidence, 'measured'); assert.ok(queued.queueSeconds >= 10);
  job.estimateStarted = Date.now() - 100000;
  assert.equal(estimates.estimate(job, { state: 'running' }).overdue, true);
  assert.equal(estimates.estimate(job, { state: 'done' }), null);
});

test('generative estimates separate model, quality and image scale and survive a restart', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-ai-estimates-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'times.json');
  let estimates = createRestorationEstimates(file); await estimates.ready;
  for (const [model, quality, seconds] of [['qwen', 'high', 24], ['qwen', 'standard', 14], ['klein', 'high', 8]]) {
    for (let i = 0; i < 3; i++) await estimates.record({ model, quality, input_size: [1152, 1536], timings: { processing: seconds } });
  }
  estimates = createRestorationEstimates(file); await estimates.ready;
  for (const [model, quality, seconds] of [['qwen', 'high', 24], ['qwen', 'standard', 14], ['klein', 'high', 8]]) {
    const job = { settings: { backend: 'comfyui', ai_model: model, ai_quality: quality }, remote: { imageSize: [1152, 1536] } };
    const result = estimates.estimate(job, { state: 'running' });
    assert.equal(result.perImageSeconds, seconds); assert.equal(result.confidence, 'measured');
  }
});
