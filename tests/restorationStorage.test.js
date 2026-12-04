const test = require('node:test');
const assert = require('node:assert/strict');
const { persistVersion, createOriginals } = require('../services/restorationStorage');

function fixture({ conflict = false, failInsert = false } = {}) {
  const calls = [];
  const connection = {
    beginTransaction: async () => calls.push('begin'),
    commit: async () => calls.push('commit'),
    rollback: async () => calls.push('rollback'),
    release: () => calls.push('release'),
    query: async (sql, args) => {
      calls.push({ sql, args });
      if (sql.includes('FOR UPDATE')) return [[{ original_path: '/uploads/source.jpg', current_path: `/uploads/${conflict ? 'changed.jpg' : 'previous-enhanced.jpg'}` }]];
      if (sql.includes('MAX(version_num)')) return [[{ version_num: 4 }]];
      if (failInsert && sql.startsWith('INSERT')) throw new Error('insert failed');
      return [{ affectedRows: 1 }];
    }
  };
  return { calls, db: { getConnection: async () => connection } };
}

test('saving adds a numbered library version and changes current image without overwriting the original', async () => {
  const { db, calls } = fixture();
  await persistVersion(db, 'enhanced.png', 7, 42, 'source.jpg', { backend: 'comfyui' }, '/uploads/previous-enhanced.jpg');
  const insert = calls.find(call => call.sql?.startsWith('INSERT'));
  assert.deepEqual(insert.args.slice(0, 3), [7, 5, '/uploads/enhanced.png']);
  const update = calls.find(call => call.sql?.startsWith('UPDATE'));
  assert.ok(!update.sql.includes('original_path'));
  assert.deepEqual(update.args, ['/uploads/enhanced.png', '/uploads/thumb-enhanced.png', 7, 42]);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

test('a source change rolls back without adding an image version', async () => {
  const { db, calls } = fixture({ conflict: true });
  assert.deepEqual(await persistVersion(db, 'enhanced.png', 7, 42, 'source.jpg', {}, '/uploads/previous-enhanced.jpg'), [{ affectedRows: 0 }]);
  assert.ok(!calls.some(call => call.sql?.startsWith('INSERT')));
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('a failed version insert rolls back and releases its database connection', async () => {
  const { db, calls } = fixture({ failInsert: true });
  await assert.rejects(persistVersion(db, 'enhanced.png', 7, 42, 'source.jpg', {}, '/uploads/previous-enhanced.jpg'), /insert failed/);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('history resolves the immutable original from this site’s image record', async () => {
  const originals = createOriginals({ query: async (_sql, args) => {
    assert.deepEqual(args, ['/uploads/original.jpg']);
    return [[{ original_path: '/uploads/original.jpg' }]];
  } }, '/fixtures/uploads');
  const found = await originals.find('original.jpg');
  assert.equal(found.isOriginal, true);
  assert.match(found.path, /original\.jpg$/);
});
