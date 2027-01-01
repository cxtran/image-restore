const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup() {
  const downloads = [];
  const context = vm.createContext({ Image: class {
    constructor() { downloads.push(this); }
  } });
  vm.runInContext(fs.readFileSync(require.resolve('../public/slideshow-images.js'), 'utf8'), context);
  return { load: context.loadSlideshowImage, downloads, image: { dataset: {} } };
}

test('photo previews use only the thumbnail belonging to the selected version', () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(require.resolve('../public/slideshow-images.js'), 'utf8'), context);
  const photo = { original_path:'/uploads/original.jpg', current_path:'/uploads/restored-new.png', icon_path:'/uploads/thumb-restored-new.png' };
  assert.equal(context.photoThumbnailPath(photo, photo.current_path), photo.icon_path);
  assert.equal(context.photoThumbnailPath(photo, photo.original_path), '');
  assert.equal(context.photoThumbnailPath(photo, '/uploads/restored-old.png'), '');
  photo.icon_path = '/uploads/icons/1-icon.jpg';
  assert.equal(context.photoThumbnailPath(photo, photo.original_path), photo.icon_path);
  assert.equal(context.photoThumbnailPath(photo, photo.current_path), '');
});

test('builder never downloads the original when a thumbnail fails', () => {
  const { load, downloads, image } = setup();
  load(image, { path: '/uploads/photo.png' });
  assert.equal(image.src, '/uploads/thumb-photo.png');
  assert.equal(downloads.length, 0);
  image.onerror();
  assert.equal(image.src, '/uploads/thumb-photo.png');
  assert.equal(image.onerror, null);
});

test('playback upgrades the thumbnail and ignores a previous slide finishing late', async () => {
  const { load, downloads, image } = setup();
  const first = load(image, { path: '/uploads/first.png' }, true);
  const second = load(image, { path: '/uploads/second.png', thumbnail_path: '/uploads/icons/second.jpg' }, true);
  downloads[0].onload();
  await first;
  assert.equal(image.src, '/uploads/icons/second.jpg');
  downloads[1].onload();
  await second;
  assert.equal(image.src, '/uploads/second.png');
  assert.equal(image.dataset.preview, 'false');
});

test('embedded and external photos load without inventing thumbnail URLs', async () => {
  for (const path of ['data:image/png;base64,AAAA', 'https://example.test/photo.png']) {
    const { load, downloads, image } = setup();
    const ready = load(image, { src: path }, true);
    assert.equal(downloads[0].src, path);
    downloads[0].onload(); await ready;
    assert.equal(image.src, path);
    assert.equal(downloads.length, 1);
  }
});

test('advancing retains the previous decoded image until the next photo is ready', async () => {
  const { load, downloads, image } = setup();
  let ready = load(image, { path: '/uploads/first.png' }, true);
  downloads[0].onload(); await ready;
  ready = load(image, { path: '/uploads/second.png' }, true);
  assert.equal(image.src, '/uploads/first.png');
  downloads[1].onload(); await ready;
  assert.equal(image.src, '/uploads/second.png');
  await load(image, { path: '/uploads/second.png' }, true);
  assert.equal(downloads.length, 2);
  await load(image, { path: '/uploads/first.png' }, true);
  assert.equal(image.src, '/uploads/first.png');
  assert.equal(downloads.length, 2);
});

test('grid images can wait for decoding without showing thumbnails first', async () => {
  const { load, downloads, image } = setup();
  const ready = load(image, { path: '/uploads/photo.png' }, true, { previewFirst: false });
  assert.equal(image.src, undefined);
  downloads[0].onload(); await ready;
  assert.equal(image.src, '/uploads/photo.png');
});
