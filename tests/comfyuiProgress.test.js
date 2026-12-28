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

test('video progress reports real sampler steps, pass boundaries and video decoding', async () => {
  let socket;
  class Socket extends EventEmitter { constructor(){super();socket=this;} terminate(){} }
  const tracker=trackProgress('https://example.com','video-job',Socket,{kind:'video'});
  tracker.setWorkflow({'4':{class_type:'DualCLIPLoader'},'16':{class_type:'KSamplerAdvanced'},'17':{class_type:'KSamplerAdvanced'},'18':{class_type:'VAEDecodeTiled'},'19':{class_type:'SaveVideo'}});
  socket.emit('open');await tracker.ready;
  const send=(type,data)=>socket.emit('message',Buffer.from(JSON.stringify({type,data:{prompt_id:'video-job',...data}})),false);
  send('executing',{node:'4'});assert.equal(tracker.state().phase,'loading');assert.match(tracker.state().status,/encoders/);
  send('executing',{node:'16'});send('progress',{node:'16',value:10,max:10});
  assert.equal(tracker.state().sampling_percent,50);assert.equal(tracker.state().progress,47.5);
  send('executing',{node:'17'});assert.equal(tracker.state().progress,47.5);
  send('progress',{node:'17',value:1,max:10});assert.equal(tracker.state().sampling_percent,55);assert.match(tracker.state().status,/1\/10 steps.*pass 2\/2/);
  send('progress',{prompt_id:'somebody-else',value:10,max:10});assert.equal(tracker.state().sampling_percent,55);
  send('executing',{node:'18'});assert.equal(tracker.state().phase,'decoding');assert.doesNotMatch(tracker.state().status,/photo|upscal/i);
  send('progress',{node:'18',value:1,max:2});assert.equal(tracker.state().phase,'decoding');
  send('executing',{node:'19'});assert.equal(tracker.state().phase,'saving');tracker.close();
});

test('single video sampler uses actual steps for percentage and derives ETA only after timed steps', async t => {
  let socket,time=1000;const original=Date.now;Date.now=()=>time;t.after(()=>{Date.now=original;});
  class Socket extends EventEmitter {constructor(){super();socket=this;}terminate(){}}
  const tracker=trackProgress('https://example.com','video',Socket,{kind:'video'});tracker.setWorkflow({'17':{class_type:'KSampler'}});socket.emit('open');await tracker.ready;
  const send=(type,data)=>socket.emit('message',Buffer.from(JSON.stringify({type,data:{prompt_id:'video',...data}})),false);
  send('executing',{node:'17'});assert.equal(tracker.state().phase,'loading');
  send('progress',{value:1,max:20});assert.equal(tracker.state().eta_seconds,null);
  time+=92000;send('progress',{value:2,max:20});assert.equal(tracker.state().sampling_percent,10);assert.equal(tracker.state().eta_seconds,1656);assert.match(tracker.state().status,/2\/20 steps.*28 min/);tracker.close();
});
