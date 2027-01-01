const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

// Existing uploads are publicly served; this fallback serves the same photo resized.
exports.createPhotoThumbnailController = ({ uploads = path.resolve('./uploads') } = {}) => {
  const cache = new Map();
  let bytes = 0;
  return async (req, res) => {
    try {
      const name = req.params.file;
      if (!name || /[/\\\0]/.test(name) || name.startsWith('.') || name.startsWith('thumb-')) return res.sendStatus(404);
      const root = await fs.realpath(uploads), file = await fs.realpath(path.join(root, name));
      if (path.dirname(file) !== root) return res.sendStatus(404);
      const stat = await fs.stat(file), key = `${file}:${stat.mtimeMs}:${stat.size}`;
      let buffer = cache.get(key);
      if (!buffer) {
        buffer = await sharp(file, {limitInputPixels: 100000000}).rotate().resize(960, 960, {fit:'inside', withoutEnlargement:true}).webp({quality:80}).toBuffer();
        while (cache.size && bytes + buffer.length > 32 * 1024 * 1024) {
          const oldest = cache.keys().next().value; bytes -= cache.get(oldest).length; cache.delete(oldest);
        }
        if (buffer.length <= 32 * 1024 * 1024) { cache.set(key, buffer); bytes += buffer.length; }
      }
      res.set('Cache-Control', 'private, max-age=3600');
      return res.type('image/webp').send(buffer);
    } catch (_) { return res.sendStatus(404); }
  };
};
