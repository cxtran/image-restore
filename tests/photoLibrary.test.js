const test = require('node:test');
const assert = require('node:assert/strict');
const { photoKind } = require('../utils/photoKind');
const { groupPhotos, latestPhotos } = require('../public/library-groups');

test('photo categories distinguish generated originals, restoration versions, and preparation', () => {
  assert.equal(photoKind({ version_num: 1, is_generated: 1 }), 'generated');
  assert.equal(photoKind({ version_num: 1, file_path: '/uploads/generated-old.png' }), 'generated');
  assert.equal(photoKind({ version_num: 2, is_prepared: 1 }), 'prepared');
  assert.equal(photoKind({ version_num: 3 }), 'restored');
  assert.equal(photoKind({ version_num: 1 }), 'uploaded');
});

test('library groups show the newest matching version and preserve every original/version', () => {
  const photo = Object.freeze({ id: 1, versions: Object.freeze([
    Object.freeze({ version_num: 1, file_path: '/uploads/original.png', kind: 'uploaded' }),
    Object.freeze({ version_num: 2, file_path: '/uploads/scan.png', kind: 'prepared' }),
    Object.freeze({ version_num: 3, file_path: '/uploads/restored3.png', kind: 'restored' }),
    Object.freeze({ version_num: 4, file_path: '/uploads/restored4.png', kind: 'restored' })
  ]) });
  const groups = groupPhotos([photo]);
  assert.equal(groups.uploaded[0].version.file_path, '/uploads/original.png');
  assert.equal(groups.prepared[0].version.file_path, '/uploads/scan.png');
  assert.equal(groups.restored[0].version.version_num, 4);
  assert.equal(groups.restored[0].count, 2);
  assert.equal(photo.versions[0].version_num, 1);
  assert.equal(groups.restored[0].photo, photo, 'Viewer retains access to the full history');
});

test('a generated photo with restoration versions appears in both relevant groups', () => {
  const groups = groupPhotos([{ id: 1, versions: [
    { version_num: 1, file_path: '/uploads/generated-example.png', kind: 'generated' },
    { version_num: 2, file_path: '/uploads/restored.png', kind: 'restored' }
  ] }]);
  assert.equal(groups.generated.length, 1); assert.equal(groups.restored.length, 1);
  assert.equal(groups.uploaded.length, 0);
});

test('legacy and empty records have sensible categories without blank cards', () => {
  const groups = groupPhotos([
    { id: 1, original_path: '/uploads/photo.png' },
    { id: 2, versions: [{ version_num: 2, file_path: '/uploads/old.png' }] },
    { id: 3, versions: [{ version_num: 1 }] }
  ]);
  assert.equal(groups.uploaded.length, 1); assert.equal(groups.restored.length, 1);
  assert.deepEqual(groupPhotos([]), { restored: [], generated: [], uploaded: [], prepared: [] });
});

test('All photos shows each photo once even when it belongs to multiple categories', () => {
  const photo = { id: 1, versions: [
    { version_num: 1, file_path: '/uploads/generated.png', kind: 'generated' },
    { version_num: 2, file_path: '/uploads/restored.png', kind: 'restored' }
  ] };
  assert.equal(Object.values(groupPhotos([photo])).flat().length, 2);
  const all = latestPhotos([photo]);
  assert.equal(all.length, 1);
  assert.equal(all[0].version.version_num, 2);
  assert.equal(all[0].count, 2);
  assert.equal(all[0].photo, photo);
});

test('All photos respects the selected current version and does not reorder saved versions', () => {
  const versions = Object.freeze([
    Object.freeze({ version_num: 1, file_path: '/uploads/original.png' }),
    Object.freeze({ version_num: 2, file_path: '/uploads/restored.png' })
  ]);
  assert.equal(latestPhotos([{ current_path: '/uploads/original.png', versions }])[0].version.version_num, 1);
  assert.equal(latestPhotos([{ current_path: '/uploads/missing.png', versions }])[0].version.version_num, 2);
  assert.equal(versions[0].version_num, 1);
});

test('All photos supports legacy originals and omits records without viewable images', () => {
  const all = latestPhotos([{ id: 1, original_path: '/uploads/legacy.png' }, { id: 2, versions: [{ version_num: 1 }] }, { id: 3 }]);
  assert.equal(all.length, 1);
  assert.equal(all[0].version.file_path, '/uploads/legacy.png');
  assert.deepEqual(latestPhotos([]), []);
});
