const fs = require('fs/promises');
const path = require('path');

function createRestorationEstimates(file) {
  let samples = [], writes = Promise.resolve();
  const ready = fs.readFile(file, 'utf8').then(data => { samples = JSON.parse(data).slice(-200); }).catch(() => {});
  async function record(state) {
    await ready;
    if (!state.timings?.processing || !state.input_size) return;
    samples.push({ pixels: state.input_size[0] * state.input_size[1], timings: state.timings, model: state.model, quality: state.quality });
    samples = samples.slice(-200);
    const data = JSON.stringify(samples);
    writes = writes.catch(() => {}).then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file + '.tmp', data);
      await fs.rename(file + '.tmp', file);
    });
    await writes;
  }
  function estimate(job, state) {
    if (['done', 'error', 'cancelled'].includes(state.state)) return null;
    if (job.settings.backend === 'comfyui') {
      const model = job.settings.ai_model || 'klein', quality = job.settings.ai_quality || 'standard';
      const pixels = (job.remote?.imageSize || [768, 768]).reduce((a, b) => a * b, 1);
      const similar = samples.filter(sample => sample.model === model && sample.quality === quality && sample.pixels / pixels > .5 && sample.pixels / pixels < 2);
      const typical = similar.length ? similar.slice(-20).reduce((sum, sample) => sum + sample.timings.processing, 0) / Math.min(20, similar.length) :
        model === 'qwen' ? (quality === 'high' ? 30 : 20) : quality === 'high' ? 10 : 5;
      if (state.state === 'running' && !job.estimateStarted) job.estimateStarted = Date.now();
      const elapsed = job.estimateStarted ? (Date.now() - job.estimateStarted) / 1000 : 0;
      const queue = state.state === 'queued' ? (state.queue_position || 1) * typical : 0;
      return { remainingSeconds: elapsed < typical ? Math.ceil(typical - elapsed + queue) : null,
        perImageSeconds: Math.ceil(typical), queueSeconds: Math.ceil(queue), confidence: similar.length >= 3 ? 'measured' : 'learning', overdue: elapsed >= typical };
    }
    const sourcePixels = job.settings._source_width * job.settings._source_height;
    const ratio = job.mode === 'preview' ? Math.min(1, 768 / Math.max(job.settings._source_width, job.settings._source_height)) : 1;
    const pixels = state.input_size ? state.input_size[0] * state.input_size[1] : sourcePixels * ratio * ratio;
    const stages = job.settings.process_order.split(',').filter(name => name !== 'none');
    const defaults = { lama: 6, deblur: 7, colorize: 15, gfpgan: 6, esrgan: 35 };
    let seconds = 2, measured = stages.length > 0;
    for (const stage of stages) {
      const similar = samples.filter(sample => Number.isFinite(sample.timings[stage]) && sample.pixels / pixels > .25 && sample.pixels / pixels < 4);
      if (similar.length < 3) measured = false;
      const factor = stage === 'lama' ? Math.min(1.5, pixels / 1000000) : pixels / 1000000;
      seconds += similar.length ? similar.reduce((sum, sample) => sum + sample.timings[stage] * Math.max(.5, Math.min(2, pixels / sample.pixels)), 0) / similar.length : defaults[stage] * Math.max(.5, factor);
    }
    const queueSeconds = state.state === 'queued' ? Math.max(1, state.queue_position || 1) * seconds : 0;
    if (state.state === 'running' && !job.estimateStarted) job.estimateStarted = Date.now();
    const elapsed = job.estimateStarted ? (Date.now() - job.estimateStarted) / 1000 : 0;
    const remaining = seconds - elapsed;
    return { remainingSeconds: remaining > 0 ? Math.ceil(remaining + queueSeconds) : null,
      queueSeconds: Math.ceil(queueSeconds), confidence: measured ? 'measured' : 'learning', overdue: remaining <= 0 };
  }
  return { ready, record, estimate };
}
module.exports = { createRestorationEstimates };
