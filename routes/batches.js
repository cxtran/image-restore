const router = require("express").Router();
const { verifyToken } = require("../middlewares/authMiddleware");
const controller =
  require("../controllers/batchRestorationController").createBatchRestorationController();
router.use(verifyToken);
router.get("/", controller.list);
router.post("/", controller.create);
router.get("/:batchId", controller.status);
router.post("/:batchId/cancel", controller.cancel);
router.post("/:batchId/retry", controller.retry);
router.post("/:batchId/items/:itemId/approve", controller.approve);
router.get("/:batchId/items/:itemId/image", controller.image);
router.get("/:batchId/zip", controller.zip);
module.exports = router;
