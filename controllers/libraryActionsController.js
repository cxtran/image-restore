const path = require('path');
const { zipArchive } = require('../utils/zipArchive');
function createLibraryActionsController(deps = {}) {
  const db = deps.db || require('../db');
  const owned = deps.owned || require('../services/ownedImage').createOwnedImages(db, path.resolve(process.env.UPLOAD_DIR || './uploads'));
  const fail = (status, message) => Object.assign(new Error(message), { status });
  const wrap = fn => async (req, res) => { try { return await fn(req, res); } catch (error) { return res.status(error.status || 500).json({ message:error.status ? error.message : 'Unable to update these photos. Please try again.' }); } };
  function idsFor(req) {
    const raw = req.body?.ids || (req.params?.id ? [Number(req.params.id)] : []);
    if (!Array.isArray(raw) || !raw.length || raw.length > 100 || raw.some(id => !Number.isSafeInteger(id) || id < 1)) throw fail(422, 'Select between 1 and 100 photos.');
    return [...new Set(raw)];
  }
  const bulk = wrap(async (req, res) => {
    const ids = idsFor(req), action = req.body.action;
    if (!['trash','restore','favorite','unfavorite','move','share','unshare'].includes(action)) throw fail(422, 'Choose a supported photo action.');
    const connection = await db.getConnection();
    try {
      await connection.beginTransaction();
      const marks = ids.map(() => '?').join(',');
      const [rows] = await connection.query(`SELECT id, deleted_at FROM images WHERE user_id = ? AND id IN (${marks}) FOR UPDATE`, [req.user.id, ...ids]);
      if (rows.length !== ids.length) throw fail(404, 'One or more photos are unavailable.');
      if (action !== 'restore' && rows.some(row => row.deleted_at)) throw fail(409, 'Restore deleted photos before changing them.');
      if (action === 'move') {
        const albumId = req.body.album_id;
        if (albumId !== null && (!Number.isSafeInteger(albumId) || albumId < 1)) throw fail(422, 'Choose an album.');
        if (albumId !== null) {
          const [[album]] = await connection.query('SELECT id FROM albums WHERE id = ? AND user_id = ?', [albumId, req.user.id]);
          if (!album) throw fail(404, 'Album not found.');
        }
        await connection.query(`UPDATE images SET album_id = ? WHERE user_id = ? AND id IN (${marks})`, [albumId, req.user.id, ...ids]);
      } else if (action === 'trash') {
        await connection.query(`UPDATE images SET deleted_at = NOW(), is_shared = 0 WHERE user_id = ? AND id IN (${marks})`, [req.user.id, ...ids]);
        await connection.query(`UPDATE image_versions SET is_shared = 0 WHERE image_id IN (${marks})`, ids);
      } else if (action === 'restore') {
        await connection.query(`UPDATE images SET deleted_at = NULL WHERE user_id = ? AND id IN (${marks})`, [req.user.id, ...ids]);
      } else if (action === 'favorite' || action === 'unfavorite') {
        await connection.query(`UPDATE images SET is_favorite = ? WHERE user_id = ? AND id IN (${marks})`, [action === 'favorite' ? 1 : 0, req.user.id, ...ids]);
      } else {
        const shared = action === 'share' ? 1 : 0;
        await connection.query(`UPDATE image_versions v JOIN images i ON i.id = v.image_id SET v.is_shared = ? WHERE i.user_id = ? AND i.id IN (${marks}) ${shared ? 'AND v.file_path = i.current_path' : ''}`, [shared, req.user.id, ...ids]);
        await connection.query(`UPDATE images SET is_shared = ? WHERE user_id = ? AND id IN (${marks})`, [shared, req.user.id, ...ids]);
      }
      await connection.commit();
      return res.json({ updated:ids, action });
    } catch (error) { await connection.rollback(); throw error; }
    finally { connection.release(); }
  });
  return {
    trashCount: wrap(async (req, res) => {
      const [[row]] = await db.query('SELECT COUNT(*) AS count FROM images WHERE user_id = ? AND deleted_at IS NOT NULL', [req.user.id]);
      return res.json({ count: Number(row.count) });
    }),
    bulk,
    trash: (req, res) => bulk({ user:req.user, params:req.params, body:{ ids:[Number(req.params.id)], action:'trash' } }, res),
    download: wrap(async (req, res) => {
      const ids = idsFor(req), files = []; let size = 0;
      for (const id of ids) {
        const photo = await owned.get(req.user.id, id, 'current');
        size += photo.bytes.length;
        if (size > 128 * 1024 * 1024) throw fail(413, 'This download exceeds 128 MB. Select fewer photos.');
        files.push({ name:`photo-${id}${path.extname(photo.name).replace(/[^.a-zA-Z0-9]/g, '')}`, bytes:photo.bytes });
      }
      res.setHeader('Content-Disposition', 'attachment; filename="photo-library.zip"');
      res.type('application/zip').send(zipArchive(files));
    }),
    permanent: wrap(async (req, res) => {
      const [[image]] = await db.query('SELECT id, deleted_at FROM images WHERE id = ? AND user_id = ?', [Number(req.params.id), req.user.id]);
      if (!image || !image.deleted_at) throw fail(404, 'Deleted photo not found.');
      return (deps.deleteImage || require('./imageController').deleteImage)(req, res);
    })
  };
}
module.exports = { createLibraryActionsController };
