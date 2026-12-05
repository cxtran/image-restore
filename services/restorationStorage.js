const path = require('path');

// Keep this site's immutable original and every saved library version referenced.
function createOriginals(db, uploads = path.resolve(process.env.UPLOAD_DIR || './uploads')) {
  return {
    async find(photo) {
      const [[row]] = await db.query('SELECT original_path FROM images WHERE original_path = ? OR id IN (SELECT image_id FROM image_versions WHERE file_path = ?) LIMIT 1', [`/uploads/${photo}`, `/uploads/${photo}`]);
      return row ? { path: path.join(uploads, path.basename(row.original_path)), isOriginal: true } : null;
    },
    async preserve() {},
    async remove() {}
  };
}

async function persistVersion(db, name, imageId, userId, sourcePhoto, settings, currentPhoto) {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    const [[image]] = await connection.query('SELECT original_path, current_path FROM images WHERE id = ? AND user_id = ? FOR UPDATE', [imageId, userId]);
    let validSource = image && path.basename(image.original_path) === sourcePhoto;
    if (image && !validSource) {
      const [[version]] = await connection.query('SELECT id FROM image_versions WHERE image_id = ? AND file_path = ? FOR UPDATE', [imageId, `/uploads/${sourcePhoto}`]);
      validSource = !!version;
    }
    if (!image || !validSource || image.current_path !== currentPhoto) {
      await connection.rollback();
      return [{ affectedRows: 0 }];
    }
    const [[latest]] = await connection.query('SELECT COALESCE(MAX(version_num), 1) AS version_num FROM image_versions WHERE image_id = ?', [imageId]);
    const file = `/uploads/${name}`;
    await connection.query('INSERT INTO image_versions (image_id, version_num, file_path, operations_json) VALUES (?, ?, ?, ?)',
      [imageId, Number(latest.version_num) + 1, file, JSON.stringify({ ...settings, source_photo: sourcePhoto })]);
    await connection.query('UPDATE images SET current_path = ?, icon_path = ? WHERE id = ? AND user_id = ?',
      [file, `/uploads/thumb-${name}`, imageId, userId]);
    await connection.commit();
    return [{ affectedRows: 1 }];
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { createOriginals, persistVersion };
