const fs = require('fs/promises');
const path = require('path');

const validId = id => typeof id === 'string' && /^(?:ai-)?[a-f0-9-]{36}$/.test(id);
function createRestorationSessions(root) {
  let writes = Promise.resolve();
  const snapshots = new Map(), buffers = new Map();
  const fields = ['id', 'userId', 'memorialId', 'settings', 'generation', 'mode', 'sourcePhoto', 'sourceStamp', 'created', 'lastStatus', 'finished', 'committed', 'localFile', 'masterFile', 'outputSize', 'stageFiles', 'cancelRequested', 'requestKey', 'fingerprint', 'batchId', 'batchIndex', 'batchCount', 'parentId', 'preparationWarnings', 'preparationSeconds'];
  async function load() {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    const jobs = [];
    for (const name of await fs.readdir(root)) {
      if (!name.endsWith('.json') || !validId(name.slice(0, -5))) continue;
      try {
        const record = JSON.parse(await fs.readFile(path.join(root, name), 'utf8'));
        if (record.version !== 1 || record.job.id !== name.slice(0, -5)) continue;
        const job = record.job;
        if (!Number.isFinite(job.created) || !Number.isInteger(job.memorialId) || !job.settings ||
            !['preview', 'full'].includes(job.mode) || typeof job.lastStatus?.state !== 'string') continue;
        if (record.reference) job.remote.reference = await fs.readFile(path.join(root, `${job.id}.reference`));
        if (record.previewBytes) job.previewBytes = await fs.readFile(path.join(root, `${job.id}.render`));
        if (record.guidanceBytes) job.guidanceBytes = await fs.readFile(path.join(root, `${job.id}.guidance`));
        job.settings = Object.freeze(job.settings);
        jobs.push(job);
      } catch (_) { /* A partial or corrupt record cannot restore a session. */ }
    }
    return jobs;
  }
  function save(job) {
    if (!validId(job.id)) return Promise.resolve();
    const record = { version: 1, job: Object.fromEntries(fields.filter(key => job[key] !== undefined).map(key => [key, job[key]])) };
    if (job.remote) { record.job.remote = { ...job.remote }; delete record.job.remote.reference; }
    if (job.preparation) record.job.preparationId = job.preparation.id;
    record.job.timingRecorded = !!job.timingRecorded;
    const binary = { reference: job.remote?.reference, render: job.previewBytes, guidance: job.guidanceBytes };
    record.reference = Buffer.isBuffer(binary.reference);
    record.previewBytes = Buffer.isBuffer(binary.render);
    record.guidanceBytes = Buffer.isBuffer(binary.guidance);
    const json = JSON.stringify(record);
    if (snapshots.get(job.id) === json && Object.entries(binary).every(([key, value]) => buffers.get(`${job.id}.${key}`) === value)) return writes;
    snapshots.set(job.id, json);
    writes = writes.catch(() => {}).then(async () => {
      await fs.mkdir(root, { recursive: true, mode: 0o700 });
      for (const [key, value] of Object.entries(binary)) {
        const name = `${job.id}.${key}`, file = path.join(root, name);
        if (Buffer.isBuffer(value)) {
          if (buffers.get(name) !== value) await fs.writeFile(file, value, { mode: 0o600 });
          buffers.set(name, value);
        } else { await fs.unlink(file).catch(() => {}); buffers.delete(name); }
      }
      const file = path.join(root, `${job.id}.json`);
      await fs.writeFile(file + '.tmp', json, { mode: 0o600 });
      await fs.rename(file + '.tmp', file);
    }).catch(error => { snapshots.delete(job.id); throw error; });
    return writes;
  }
  function remove(id) {
    if (!validId(id)) return Promise.resolve();
    writes = writes.catch(() => {}).then(async () => {
      await Promise.all(['json', 'json.tmp', 'reference', 'render', 'guidance'].map(extension => fs.unlink(path.join(root, `${id}.${extension}`)).catch(() => {})));
      snapshots.delete(id); buffers.delete(`${id}.reference`); buffers.delete(`${id}.render`); buffers.delete(`${id}.guidance`);
    });
    return writes;
  }
  async function sweep(keep, cutoff) {
    await writes.catch(() => {});
    for (const name of await fs.readdir(root)) {
      const match = /^(.*)\.(json(?:\.tmp)?|reference|render|guidance)$/.exec(name);
      if (!match || !validId(match[1]) || keep.has(match[1])) continue;
      const file = path.join(root, name), stat = await fs.stat(file).catch(() => null);
      if (stat && stat.mtimeMs < cutoff) await fs.unlink(file).catch(() => {});
    }
  }
  return { load, save, remove, sweep };
}
module.exports = { createRestorationSessions };
