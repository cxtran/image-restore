const express = require('express');
const imageController = require('../controllers/imageController');
const { verifyToken } = require('../middlewares/authMiddleware');

const router = express.Router();
const library = require('../controllers/libraryActionsController').createLibraryActionsController();
router.get('/trash-count', verifyToken, library.trashCount);
router.post('/bulk', verifyToken, library.bulk);
router.post('/bulk-download', verifyToken, library.download);
router.delete('/trash/:id', verifyToken, library.permanent);
const restoration = require('../controllers/restorationController');
router.post('/:id/prepare-scan', verifyToken, require('../controllers/scanController').createScanController());
router.post('/:id/export', verifyToken, require('../controllers/exportController').createExportController());
router.get('/:id/restore/availability', verifyToken, restoration.availability);
router.get('/:id/restore/session', verifyToken, restoration.session);
router.get('/:id/restore/versions/:versionNum/settings', verifyToken, restoration.savedSettings);
router.get('/:id/restore/jobs/:jobId/master', verifyToken, restoration.master);
router.get('/:id/restore/jobs/:jobId', verifyToken, restoration.status);
router.get('/:id/restore/jobs/:jobId/stages/:stage', verifyToken, restoration.stage);
for (const action of ['start', 'finalize', 'cancel', 'render', 'commit']) {
  router.post(`/:id/restore/${action}`, verifyToken, restoration[action]);
}
router.post('/:id/restore/suggest-mask', verifyToken, restoration.suggestMask);
router.post('/:id/restore/color-strength', verifyToken, restoration.colorStrength);

router.post('/upload', verifyToken, imageController.uploadMiddleware, imageController.uploadPhoto);
router.post('/uploads', verifyToken, imageController.multipleUploadMiddleware, imageController.uploadMultiplePhotos);
router.get('/albums', verifyToken, imageController.listAlbums);
router.post('/albums', verifyToken, imageController.createAlbum);
router.post('/albums/:albumId/cover', verifyToken, require('../controllers/albumCoverController').createAlbumCoverController());
router.get('/', verifyToken, imageController.listMyImages);
router.get('/:id/preview', verifyToken, require('../controllers/libraryPreviewController').createLibraryPreviewController());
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
router.delete('/:id', verifyToken, library.trash);

router.use((error,req,res,next)=>{
  if(error.name==='MulterError')return res.status(error.code==='LIMIT_FILE_SIZE'?413:422).json({message:error.code==='LIMIT_FILE_SIZE'?'Each photo must be 25 MB or smaller.':'Choose at most 20 photos with the correct upload field.'});
  next(error);
});
module.exports = router;
