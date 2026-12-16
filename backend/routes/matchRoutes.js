import express from "express";
import { likeProfile, superLikeProfile, passProfile, rewindLastSwipe } from "../controllers/swipeController.js";
import { unmatchProfile, getMatches, getLikedByProfiles } from "../controllers/matchController.js";
import { protect } from "../middleware/authMiddleware.js";
import { swipeLimiter } from "../middleware/rateLimiters.js";

const router = express.Router();

router.post("/like", protect, swipeLimiter, likeProfile);
router.post("/super-like", protect, swipeLimiter, superLikeProfile);
router.post("/pass", protect, swipeLimiter, passProfile);
router.post("/rewind", protect, swipeLimiter, rewindLastSwipe);

router.post("/unmatch", protect, unmatchProfile);
router.get("/matches", protect, getMatches);
router.get("/liked-by", protect, getLikedByProfiles);

export default router;
