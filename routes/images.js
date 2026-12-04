const express = require('express');
const imageController = require('../controllers/imageController');
const { verifyToken } = require('../middlewares/authMiddleware');

const router = express.Router();
const restoration = require('../controllers/restorationController');
router.get('/:id/restore/availability', verifyToken, restoration.availability);
router.get('/:id/restore/session', verifyToken, restoration.session);
router.get('/:id/restore/jobs/:jobId/master', verifyToken, restoration.master);
router.get('/:id/restore/jobs/:jobId', verifyToken, restoration.status);
router.get('/:id/restore/jobs/:jobId/stages/:stage', verifyToken, restoration.stage);
router.get('/:id/restore/history', verifyToken, restoration.history);
router.get('/:id/restore/history/:versionId/image', verifyToken, restoration.historyImage);
for (const action of ['start', 'finalize', 'cancel', 'render', 'commit']) {
  router.post(`/:id/restore/${action}`, verifyToken, restoration[action]);
}
router.post('/:id/restore/suggest-mask', verifyToken, restoration.suggestMask);
router.post('/:id/restore/history/restore', verifyToken, restoration.restoreVersion);

router.post('/upload', verifyToken, imageController.uploadMiddleware, imageController.uploadPhoto);
router.get('/albums', verifyToken, imageController.listAlbums);
router.post('/albums', verifyToken, imageController.createAlbum);
router.get('/', verifyToken, imageController.listMyImages);
router.get('/shared', verifyToken, imageController.listSharedImages);
router.post('/:id/original', verifyToken, imageController.uploadMiddleware, imageController.replaceOriginalImage);
router.post('/:id/caption', verifyToken, imageController.updateImageCaption);
router.post('/:id/album', verifyToken, imageController.assignImageAlbum);
router.post('/:id/process', verifyToken, imageController.processImage);
router.post('/:id/preview/discard', verifyToken, imageController.discardPreviewImage);
router.post('/:id/accept', verifyToken, imageController.acceptEnhancedImage);
router.post('/:id/share', verifyToken, imageController.setImageShared);
router.delete('/:id/versions', verifyToken, imageController.deleteEnhancedVersions);
router.delete('/:id/enhanced', verifyToken, imageController.deleteAllEnhancedVersions);
router.get('/:id/download', verifyToken, imageController.downloadImage);
router.delete('/:id', verifyToken, imageController.deleteImage);

module.exports = router;
