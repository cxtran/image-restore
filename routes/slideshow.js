const express = require('express');
const { verifyToken } = require('../middlewares/authMiddleware');
const slideshowController = require('../controllers/slideshowController');

const router = express.Router();
const email=require('../controllers/slideshowEmailController').createSlideshowEmailController();
router.get('/view/:id', slideshowController.getPublicSlideshow);

router.get('/music', verifyToken, slideshowController.listMusic);
router.post('/music/upload', verifyToken, slideshowController.uploadMusicMiddleware, slideshowController.uploadMusic);
router.get('/private', verifyToken, slideshowController.listPrivateSlideshows);
router.post('/private', verifyToken, slideshowController.createPrivateSlideshow);
router.get('/private/:id', verifyToken, slideshowController.getPrivateSlideshow);
router.get('/private/:id/email', verifyToken, email.status);
router.post('/private/:id/email', verifyToken, email.send);
router.post('/private/:id/cover', verifyToken, slideshowController.updateSlideshowCover);
router.put('/private/:id', verifyToken, slideshowController.updatePrivateSlideshow);
router.delete('/private/:id', verifyToken, slideshowController.deletePrivateSlideshow);

module.exports = router;
