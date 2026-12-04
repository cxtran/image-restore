const test = require('node:test');
const assert = require('node:assert/strict');
const { createRestorationScheduler } = require('../utils/restorationScheduler');

test('scheduling reuses the current model but bounds other-model waits and releases failed submissions', async () => {
  let time = 10000, waits = 0;
  const scheduler = createRestorationScheduler({ now: () => time, wait: async ms => { time += ms; waits++; }, maxWaitMs: 1000, warmWindowMs: 500 });
  await scheduler.run('qwen', 'batch-a', 'a', async () => 'a');
  await scheduler.run('qwen', 'batch-a', 'b', async () => 'b');
  assert.equal(waits, 0);
  const began = time;
  await scheduler.run('klein', 'batch-b', 'c', async () => 'c');
  assert.equal(time - began, 1000, 'A different model cannot be starved');
  scheduler.finished('a'); scheduler.finished('b'); scheduler.finished('c');
  await assert.rejects(scheduler.run('klein', null, 'failed', async () => { throw new Error('Rejected'); }));
  const before = time;
  await scheduler.run('qwen', null, 'd', async () => 'd');
  assert.ok(time - before <= 500, 'A rejected submission must not retain an active slot');
});

test('completed jobs release model reservations even after their browser disappears', async () => {
  let time = 10000, completed = false;
  const scheduler = createRestorationScheduler({ now: () => time, wait: async ms => { time += ms; completed = true; }, probe: async () => completed, maxWaitMs: 10000, warmWindowMs: 0 });
  await scheduler.run('qwen', 'a', 'a', async () => {});
  const began = time;
  await scheduler.run('klein', 'b', 'b', async () => {});
  assert.ok(time - began < 10000);
});
