exports.createAlbumCoverController = (db = require('../db')) => async (req, res) => {
  const albumId = Number(req.params.albumId);
  const imageId = req.body?.image_id === null ? null : Number(req.body?.image_id);
  const mode = req.body?.cover_mode || 'auto';
  if (!['auto','sample'].includes(mode) || (mode === 'sample' && imageId !== null)) return res.status(400).json({ message: 'Invalid cover option' });
  if (!Number.isSafeInteger(albumId) || albumId < 1 || (imageId !== null && (!Number.isSafeInteger(imageId) || imageId < 1))) {
    return res.status(400).json({ message: 'Invalid album or photo id' });
  }
  try {
    const [albums] = await db.query('SELECT id FROM albums WHERE id = ? AND user_id = ?', [albumId, req.user.id]);
    if (!albums.length) return res.status(404).json({ message: 'Album not found' });
    if (imageId !== null) {
      const [images] = await db.query('SELECT id FROM images WHERE id = ? AND album_id = ? AND user_id = ? AND deleted_at IS NULL', [imageId, albumId, req.user.id]);
      if (!images.length) return res.status(404).json({ message: 'Photo not found in this album' });
    }
    await db.query('UPDATE albums SET cover_image_id = ?, cover_mode = ? WHERE id = ? AND user_id = ?', [imageId, mode, albumId, req.user.id]);
    return res.json({ id: albumId, cover_image_id: imageId, cover_mode: mode });
  } catch (error) {
    return res.status(500).json({ message: 'Unable to update album cover' });
  }
};
