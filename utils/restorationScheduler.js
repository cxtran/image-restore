// Advisory scheduling for this app's jobs only. It never interrupts or reorders
// another client's ComfyUI queue. Bounded waits keep other models responsive.
function createRestorationScheduler({ probe, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)), maxWaitMs = 30000, warmWindowMs = 5000 } = {}) {
  const active = new Map();
  let warm = null, lastProbe = 0, checking = null;
  function finished(id) {
    const entry = active.get(id);
    if (entry) { warm = { model: entry.model, batch: entry.batch, until: now() + warmWindowMs }; active.delete(id); }
  }
  async function refresh() {
    if (!probe || now() - lastProbe < 1500) return;
    if (!checking) checking = (async () => {
      lastProbe = now();
      for (const [id, entry] of active) if (now() - entry.created > 180000) finished(id);
      await Promise.all([...active.keys()].slice(0, 16).map(async id => {
        if (await probe(id).catch(() => false)) finished(id);
      }));
    })().finally(() => { checking = null; });
    await checking;
  }
  async function run(model, batch, id, submit) {
    const started = now();
    while (now() - started < maxWaitMs) {
      const different = [...active.values()].some(entry => entry.model !== model);
      const reserved = !active.size && warm && warm.until > now() && warm.model !== model && warm.batch && warm.batch !== batch;
      if (!different && !reserved) break;
      await refresh();
      await wait(250);
    }
    active.set(id, { model, batch, created: now() });
    try { return await submit(); }
    catch (error) { active.delete(id); throw error; }
  }
  return { run, finished };
}
module.exports = { createRestorationScheduler };
