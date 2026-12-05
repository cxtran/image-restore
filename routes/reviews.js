const router = require("express").Router(),
  { verifyToken } = require("../middlewares/authMiddleware");
const controller =
  require("../controllers/reviewController").createReviewController();
router.get("/public/:token", controller.publicView);
router.get("/public/:token/assets/:assetId", controller.asset);
router.post("/public/:token/feedback", controller.feedback);
router.get("/", verifyToken, controller.list);
router.post("/", verifyToken, controller.create);
router.post("/:reviewId/revoke", verifyToken, controller.revoke);
module.exports = router;
