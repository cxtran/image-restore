const router = require('express').Router();
const { verifyToken } = require('../middlewares/authMiddleware');
const controller = require('../controllers/generationController').createGenerationController();
router.use(verifyToken);
router.get('/', controller.list);
router.get('/models', controller.models);
router.post('/', controller.start);
router.get('/:id', controller.status);
module.exports = router;
