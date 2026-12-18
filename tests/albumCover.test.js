const test = require('node:test');
const assert = require('node:assert/strict');
const { createAlbumCoverController } = require('../controllers/albumCoverController');

async function request(imageId, { album = true, photo = true } = {}) {
  const writes = [];
  const handler = createAlbumCoverController({ query: async (sql, args) => {
    if (sql.startsWith('UPDATE')) { writes.push(args); return [{ affectedRows: 1 }]; }
    if (sql.includes('FROM albums')) {
      assert.deepEqual(args, [3, 9]); return [album ? [{ id: 3 }] : []];
    }
    assert.deepEqual(args, [imageId, 3, 9]); return [photo ? [{ id: imageId }] : []];
  } });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
  await handler({ params: { albumId: '3' }, user: { id: 9 }, body: { image_id: imageId } }, res);
  return { res, writes };
}

test('album cover saves owned album photos and supports automatic cover', async () => {
  assert.deepEqual((await request(12)).writes, [[12, 3, 9]]);
  assert.deepEqual((await request(null)).writes, [[null, 3, 9]]);
});

test('album cover rejects invalid IDs, inaccessible albums, and photos outside the album', async () => {
  assert.equal((await request('bad')).res.code, 400);
  for (const options of [{ album: false }, { photo: false }]) {
    const result = await request(12, options);
    assert.equal(result.res.code, 404);
    assert.deepEqual(result.writes, []);
  }
});
