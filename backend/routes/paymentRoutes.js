import express from "express";
import { getTransactionStatus } from "../controllers/transactionController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

// Protected — called by the app with a Bearer token
router.get("/status/:transactionUuid", protect, getTransactionStatus);

export default router;
