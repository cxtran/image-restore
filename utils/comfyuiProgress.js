const WebSocket = require('ws');

// Percentages describe pipeline stages, not elapsed time. Never infer progress
// from another client's sampler or let sampling completion mean image-ready.
function trackProgress(baseURL, id, Socket = WebSocket, { ttlMs = 10 * 60 * 1000 } = {}) {
  const url = new URL(baseURL);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = url.pathname.replace(/\/$/, '') + '/ws';
  url.search = new URLSearchParams({ clientId: id }).toString();
  const socket = new Socket(url.toString(), { handshakeTimeout: 1500 });
  let current = null, closed = false;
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
  return { ready, close, state: () => current };
}

module.exports = { trackProgress };
