const WebSocket = require('ws');

// Percentages describe pipeline stages, not elapsed time. Never infer progress
// from another client's sampler or let sampling completion mean image-ready.
function trackProgress(baseURL, id, Socket = WebSocket, { ttlMs = 10 * 60 * 1000, kind = 'image' } = {}) {
  const url = new URL(baseURL);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = url.pathname.replace(/\/$/, '') + '/ws';
  url.search = new URLSearchParams({ clientId: id }).toString();
  const socket = new Socket(url.toString(), { handshakeTimeout: 1500 });
  let current = null, closed = false;
  let workflow = {}, activeNode = null, previousStep = null;
  const stepTimes = [];
  const setWorkflow = graph => { workflow = graph || {}; };
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(expiry);
    socket.terminate();
  }
  const expiry = setTimeout(close, ttlMs);
  expiry.unref?.();
  const ready = new Promise(resolve => {
    const timeout = setTimeout(resolve, 1600);
    socket.once('open', () => { clearTimeout(timeout); resolve(); });
    socket.once('error', () => { clearTimeout(timeout); resolve(); });
  });
  socket.on('error', () => { current = null; close(); });
  socket.on('close', () => { current = null; close(); });
  socket.on('message', (raw, binary) => {
    if (binary || closed) return;
    let event;
    try { event = JSON.parse(raw.toString()); } catch { return; }
    const data = event.data;
    if (!data || data.prompt_id !== id) return;
    let next;
    if (kind === 'video') {
      if (event.type === 'execution_start') next = { progress: 2, phase: 'loading', status: 'Preparing video models' };
      if (event.type === 'executing' && data.node != null) {
        activeNode = String(data.node);
        const type = workflow[activeNode]?.class_type || '';
        if (/Sampler/.test(type)) {
          previousStep = null; stepTimes.length = 0;
          next = { progress: current?.progress || 8, phase: 'loading', status: 'Loading video model and initializing sampler' };
        } else if (/VAEDecode/.test(type)) next = { progress: 90, phase: 'decoding', status: 'Decoding video frames' };
        else if (/SaveVideo|CreateVideo|VideoCombine/.test(type)) next = { progress: 94, phase: 'saving', status: 'Encoding and saving video' };
        else if (/Loader|Encode|ImageToVideo/.test(type)) next = { progress: current?.progress || 4, phase: 'loading', status: /Text|CLIP/.test(type) ? 'Loading encoders and preparing instructions' : 'Loading video models and reference image' };
      }
      if (event.type === 'progress' && Number.isFinite(data.value) && Number.isFinite(data.max) && data.max > 0) {
        const samplers = Object.keys(workflow).filter(key => /KSampler|SamplerCustom/.test(workflow[key]?.class_type || ''));
        const node = String(data.node ?? activeNode ?? ''), isSampler = !samplers.length || samplers.includes(node);
        if (isSampler) {
          const index = Math.max(0, samplers.indexOf(node)), count = Math.max(1, samplers.length), step = Math.max(0, Math.min(data.max, data.value)), time = Date.now();
          if (previousStep?.node === node && step > previousStep.step) {
            stepTimes.push((time - previousStep.time) / 1000 / (step - previousStep.step));
            if (stepTimes.length > 4) stepTimes.shift();
          }
          if (!previousStep || step > previousStep.step || previousStep.node !== node) previousStep = { node, step, time };
          const secondsPerStep = stepTimes.length ? stepTimes.reduce((a, b) => a + b, 0) / stepTimes.length : null;
          const eta = secondsPerStep != null ? Math.ceil(secondsPerStep * (data.max - step)) : null;
          next = { progress: 10 + 75 * (index + step / data.max) / count, phase: 'sampling', step, steps: data.max,
            sampling_percent: Math.round(100 * (index + step / data.max) / count), eta_seconds: eta,
            status: `Sampling video · ${step}/${data.max} steps${count > 1 ? ` · pass ${index + 1}/${count}` : ''}${eta > 0 ? ` · ~${Math.max(1, Math.ceil(eta / 60))} min left in this pass` : ''}` };
        }
      }
      if (next) current = { ...next, progress: Math.max(current?.progress || 0, next.progress) };
      return;
    }
    if (event.type === 'execution_start') next = { progress: 2, status: 'Preparing AI models' };
    if (event.type === 'executing') {
      if (['6', '7', '8'].includes(String(data.node))) next = { progress: 8, status: 'Encoding photo and instructions' };
      if (String(data.node) === '18') next = { progress: 90, status: 'Decoding restored photo' };
      if (String(data.node) === '20' || String(data.node) === '21') next = { progress: 92, status: 'AI detail upscaling (RealESRGAN)' };
      if (String(data.node) === '19') next = { progress: 94, status: 'Saving generated photo' };
    }
    if (event.type === 'progress' && Number.isFinite(data.value) && Number.isFinite(data.max) && data.max > 0) {
      next = { progress: 10 + 75 * Math.max(0, Math.min(1, data.value / data.max)), status: `Generating photo (${data.value}/${data.max} steps)` };
    }
    if (next && (!current || next.progress >= current.progress)) current = next;
  });
  return { ready, close, state: () => current, setWorkflow };
}

module.exports = { trackProgress };
