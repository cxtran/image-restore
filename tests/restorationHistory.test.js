const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { createRestorationHistory } = require('../utils/restorationHistory');

test('history publishes atomically, separates owners and removes only the named memorial archive', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lotus-history-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'private'), source = path.join(dir, 'photo.png');
  await fs.writeFile(source, Buffer.from('fixture-image'));
  const history = createRestorationHistory(root);
  const prepared = await history.prepare(42, 7, source, 'Before enhancement');
  assert.deepEqual(await history.list(42, 7), []);
  await prepared.publish();
  assert.equal((await history.list(42, 7)).length, 1);
  assert.equal(await history.get(99, 7, prepared.entry.id), null);
  assert.equal(await history.get(42, 7, '../photo.png'), null);
  const duplicate = await history.prepare(42, 7, source, 'Same version'); await duplicate.publish();
  assert.equal((await history.list(42, 7)).length, 1);
  await assert.rejects(history.remove(42, '../7'));
  await history.remove(42, 7);
  assert.deepEqual(await history.list(42, 7), []);
  assert.equal((await fs.readFile(source)).toString(), 'fixture-image');
});
