const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { trackProgress } = require('../utils/comfyuiProgress');

test('live progress is scoped to its job, monotonic and reserves image finalization', async () => {
  let socket;
  class Socket extends EventEmitter {
    constructor(url) { super(); socket = this; assert.equal(new URL(url).searchParams.get('clientId'), 'own-job'); }
    terminate() { this.terminated = true; }
  }
  const tracker = trackProgress('https://example.com', 'own-job', Socket);
  socket.emit('open'); await tracker.ready;
  const send = (type, data) => socket.emit('message', Buffer.from(JSON.stringify({ type, data })), false);
  send('progress', { prompt_id: 'other-job', value: 4, max: 4 });
  send('progress', { value: 4, max: 4 });
  assert.equal(tracker.state(), null);
  send('execution_start', { prompt_id: 'own-job' });
  assert.equal(tracker.state().progress, 2);
  send('progress', { prompt_id: 'own-job', value: 2, max: 4 });
  assert.equal(tracker.state().progress, 47.5);
  send('executing', { prompt_id: 'own-job', node: '8' });
  assert.equal(tracker.state().progress, 47.5);
  send('progress', { prompt_id: 'own-job', value: 4, max: 4 });
  assert.equal(tracker.state().progress, 85);
  send('executing', { prompt_id: 'own-job', node: '18' });
  assert.equal(tracker.state().progress, 90);
  send('executing', { prompt_id: 'own-job', node: '19' });
  assert.equal(tracker.state().progress, 94);
  socket.emit('error', new Error('Offline'));
  assert.equal(tracker.state(), null);
  assert.equal(socket.terminated, true);
  tracker.close();
});
