import express from "express";
import { getTransactionStatus } from "../controllers/transactionController.js";
import {
  getFonepayBanks,
  initiateFonepayPayment,
  verifyFonepayPayment,
  cancelFonepayPayment,
} from "../controllers/fonepayController.js";
import { protect } from "../middleware/authMiddleware.js";
import { paymentLimiter } from "../middleware/rateLimiters.js";

const router = express.Router();

// Protected — called by the app with a Bearer token
router.get("/fonepay/banks", protect, getFonepayBanks);
router.post("/fonepay/initiate", protect, paymentLimiter, initiateFonepayPayment);
router.post("/fonepay/verify/:transactionUuid", protect, paymentLimiter, verifyFonepayPayment);
router.post("/fonepay/cancel/:transactionUuid", protect, paymentLimiter, cancelFonepayPayment);
router.get("/status/:transactionUuid", protect, getTransactionStatus);

export default router;
