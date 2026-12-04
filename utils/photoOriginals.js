const fs = require('fs').promises;
const constants = require('fs').constants;
const path = require('path');

function createPhotoOriginals(root = path.join(__dirname, '..')) {
  const uploads = path.join(root, 'uploads');
  const originals = path.join(root, 'data', 'photo-originals');
  function filename(value) {
    if (typeof value !== 'string' || !value || value === '.' || value === '..' || /[\\/:\0]/.test(value) || path.basename(value) !== value) throw new Error('Invalid photo filename');
    return value;
  }
  async function exists(file) {
    try { await fs.access(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }
  async function find(photo) {
    const name = filename(photo);
    const preserved = path.join(originals, name);
    if (await exists(preserved)) {
      let metadata = {};
      try { metadata = JSON.parse(await fs.readFile(preserved + '.json', 'utf8')); }
      catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
      return { path: preserved, preserved: true, isOriginal: metadata.original === true };
    }
    const current = path.join(uploads, name);
    return await exists(current) ? { path: current, preserved: false } : null;
  }
  async function preserve(photo, uploadedOriginal, previousPhoto) {
    const destination = path.join(originals, filename(photo));
    let source = path.join(uploads, filename(photo));
    let isOriginal = !previousPhoto;
    // An edit (including a submitted photoOriginal field) cannot establish a
    // new origin for an existing portrait. Always inherit its saved source.
    if (previousPhoto) {
      const previous = await find(previousPhoto);
      if (!previous) throw new Error('Original photo is unavailable; refusing to replace it with an edited image');
      source = previous.path; isOriginal = previous.isOriginal === true;
    } else if (uploadedOriginal) source = path.join(uploads, filename(uploadedOriginal));
    await fs.mkdir(originals, { recursive: true });
    try {
      await fs.copyFile(source, destination, constants.COPYFILE_EXCL);
      await fs.writeFile(destination + '.json', JSON.stringify({ original: isOriginal }), { flag: 'wx' });
    }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (uploadedOriginal && uploadedOriginal !== photo) await fs.unlink(path.join(uploads, filename(uploadedOriginal)));
    return destination;
  }
  async function remove(photo) {
    if (!photo) return;
    try { await fs.unlink(path.join(originals, filename(photo))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { await fs.unlink(path.join(originals, filename(photo)) + '.json'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return { find, preserve, remove };
}

module.exports = createPhotoOriginals();
module.exports.createPhotoOriginals = createPhotoOriginals;
