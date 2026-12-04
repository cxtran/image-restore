// Per-adapter, bounded cache of immutable prepared input images. Jobs keep
// separate IDs, output files and cancellation even when their input is shared.
function createInputCache(options = {}) {
  const now = options.now || Date.now;
  const ttl = options.ttlMs ?? 10 * 60 * 1000;
  const maxEntries = options.maxEntries ?? 16;
  const maxBytes = options.maxBytes ?? 64 * 1024 * 1024;
  const entries = new Map();
  let bytes = 0;
  function remove(key) {
    const entry = entries.get(key);
    if (entry) bytes -= entry.size || 0;
    entries.delete(key);
  }
  function prune() {
    for (const [key, entry] of entries) if (entry.expires <= now()) remove(key);
    while (entries.size > maxEntries || bytes > maxBytes) remove(entries.keys().next().value);
  }
  function get(key, prepare) {
    prune();
    let entry = entries.get(key);
    if (entry) {
      entries.delete(key); entries.set(key, entry);
      return entry.promise;
    }
    entry = { expires: now() + ttl, size: 0 };
    entry.promise = Promise.resolve().then(prepare).then(value => {
      entry.value = value; entry.size = value.normalized.data.length;
      if (entries.get(key) === entry) { bytes += entry.size; prune(); }
      return value;
    }).catch(error => {
      if (entries.get(key) === entry) remove(key);
      throw error;
    });
    entries.set(key, entry); prune();
    return entry.promise;
  }
  function invalidate(key, value) {
    if (entries.get(key)?.value === value) remove(key);
  }
  return { get, invalidate };
}

module.exports = { createInputCache };
