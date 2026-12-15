// Legacy archive format helper retained for offline migration; not used by the application.
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

function createRestorationHistory(root) {
  function directory(userId, memorialId) {
    if (![userId, memorialId].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0)) throw new Error('Invalid history owner');
    return path.join(root, String(Number(userId)), String(Number(memorialId)));
  }
  async function list(userId, memorialId) {
    const dir = directory(userId, memorialId);
    let names;
    try { names = await fs.readdir(dir); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    const entries = await Promise.all(names.filter(name => /^[a-f0-9-]{36}\.json$/.test(name)).map(async name => JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'))));
    return entries.sort((a, b) => b.created.localeCompare(a.created) || b.id.localeCompare(a.id));
  }
  async function prepare(userId, memorialId, file, label) {
    const dir = directory(userId, memorialId);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const id = crypto.randomUUID(), data = await fs.readFile(file);
    const hash = crypto.createHash('sha256').update(data).digest('hex');
    const existing = (await list(userId, memorialId)).find(entry => entry.hash === hash);
    if (existing) return { entry: existing, publish: async () => {}, discard: async () => {} };
    const entry = { id, created: new Date().toISOString(), label, hash };
    const image = path.join(dir, id + '.image'), pending = path.join(dir, id + '.pending');
    await fs.writeFile(image, data, { flag: 'wx', mode: 0o600 });
    try { await fs.writeFile(pending, JSON.stringify(entry), { flag: 'wx', mode: 0o600 }); }
    catch (error) { await fs.unlink(image).catch(() => {}); throw error; }
    return { entry,
      publish: () => fs.rename(pending, path.join(dir, id + '.json')),
      discard: () => Promise.allSettled([fs.unlink(image), fs.unlink(pending)]) };
  }
  async function get(userId, memorialId, id) {
    if (!/^[a-f0-9-]{36}$/.test(id || '')) return null;
    const entry = (await list(userId, memorialId)).find(item => item.id === id);
    return entry ? { ...entry, file: path.join(directory(userId, memorialId), id + '.image') } : null;
  }
  async function remove(userId, memorialId) {
    const target = path.resolve(directory(userId, memorialId));
    if (!target.startsWith(path.resolve(root) + path.sep)) throw new Error('Invalid history directory');
    await fs.rm(target, { recursive: true, force: true });
  }
  return { list, prepare, get, remove };
}
module.exports = { createRestorationHistory };
