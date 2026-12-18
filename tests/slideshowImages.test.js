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

test('builder uses only the thumbnail and falls back when missing', () => {
  const { load, downloads, image } = setup();
  load(image, { path: '/uploads/photo.png' });
  assert.equal(image.src, '/uploads/thumb-photo.png');
  assert.equal(downloads.length, 0);
  image.onerror();
  assert.equal(image.src, '/uploads/photo.png');
  assert.equal(image.onerror, null);
});

test('playback upgrades the thumbnail and ignores a previous slide finishing late', () => {
  const { load, downloads, image } = setup();
  load(image, { path: '/uploads/first.png' }, true);
  load(image, { path: '/uploads/second.png', thumbnail_path: '/uploads/icons/second.jpg' }, true);
  downloads[0].onload();
  assert.equal(image.src, '/uploads/icons/second.jpg');
  downloads[1].onload();
  assert.equal(image.src, '/uploads/second.png');
  assert.equal(image.dataset.preview, 'false');
});

test('embedded and external photos load without inventing thumbnail URLs', () => {
  for (const path of ['data:image/png;base64,AAAA', 'https://example.test/photo.png']) {
    const { load, downloads, image } = setup();
    load(image, { src: path }, true);
    assert.equal(image.src, path);
    assert.equal(downloads.length, 0);
  }
});
