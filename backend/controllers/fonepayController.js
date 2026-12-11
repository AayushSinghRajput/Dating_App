import User from "../models/userModel.js";
import Transaction from "../models/transactionModel.js";
import { getPremiumPlanPriceNpr } from "../config/payment.js";
import {
  isFonepayAvailableForUser,
  getBanksList,
  generateIntentQr,
} from "../services/fonepayClient.js";
import {
  generateFonepayTransactionId,
  computeFonepayExpiresAt,
  verifyAndSyncFonepayTransaction,
  cancelFonepayTransaction,
} from "../services/fonepayService.js";

// @desc    Get Fonepay availability & sanitized bank list for intent checkout
// @route   GET /api/payments/fonepay/banks
// @access  Private
export const getFonepayBanks = async (req, res) => {
  if (!isFonepayAvailableForUser(req.user.id)) {
    return res.status(200).json({ enabled: false, banks: [] });
  }

  try {
    const banks = await getBanksList();
    return res.status(200).json({ enabled: true, banks });
  } catch (err) {
    console.error(`[Fonepay] Failed to fetch bank list: ${err.message}`);
    return res.status(502).json({ message: "Failed to load Fonepay bank list" });
  }
};

// @desc    Create a pending Fonepay transaction and generate intent QR + WebSocket URL
// @route   POST /api/payments/fonepay/initiate
// @access  Private
export const initiateFonepayPayment = async (req, res) => {
  const userId = req.user.id;
  if (!isFonepayAvailableForUser(userId)) {
    return res.status(503).json({ message: "Fonepay checkout is currently unavailable." });
  }

  const { plan = "premium_monthly" } = req.body || {};
  if (plan !== "premium_monthly") {
    return res.status(400).json({ message: "Unsupported subscription plan." });
  }

  const amount = getPremiumPlanPriceNpr();
  if (!Number.isFinite(amount) || amount < 1) {
    return res.status(500).json({ message: "Invalid subscription price configuration." });
  }

  const transactionUuid = generateFonepayTransactionId("SLFP");
  const expiresAt = computeFonepayExpiresAt();

  const transaction = await Transaction.create({
    user: userId,
    provider: "fonepay",
    plan,
    amount,
    currency: "NPR",
    status: "pending",
    transactionUuid,
    expiresAt,
  });

  try {
    const qr = await generateIntentQr({
      amount,
      billId: transactionUuid,
      referenceLabel: transactionUuid,
    });

    transaction.providerMeta = {
      prn: qr.prn,
      terminalId: qr.terminalId,
      websocketUrl: qr.websocketUrl,
      qrDisplayName: qr.qrDisplayName,
    };
    await transaction.save();

    return res.status(201).json({
      transactionUuid,
      amount,
      currency: "NPR",
      expiresAt,
      qrMessage: qr.qrMessage,
      qrString: qr.qrString,
      websocketUrl: qr.websocketUrl,
      qrDisplayName: qr.qrDisplayName,
    });
  } catch (err) {
    transaction.status = "failed";
    await transaction.save();
    console.error(`[Fonepay] QR generation failed for ${transactionUuid}: ${err.message}`);
    return res.status(502).json({ message: "Could not start Fonepay payment. Please try again." });
  }
};

// @desc    Verify a Fonepay transaction with Fonepay and settle if paid
// @route   POST /api/payments/fonepay/verify/:transactionUuid
// @access  Private
export const verifyFonepayPayment = async (req, res) => {
  const transaction = await Transaction.findOne({
    transactionUuid: req.params.transactionUuid,
    user: req.user.id,
    provider: "fonepay",
  });

  if (!transaction) {
    return res.status(404).json({ message: "Transaction not found" });
  }

  try {
    const result = await verifyAndSyncFonepayTransaction(transaction);
    const user = await User.findById(req.user.id).select("isPremium premiumExpiresAt").lean();

    return res.status(200).json({
      status: result.status,
      settledNow: result.settledNow,
      isPremium: Boolean(user?.isPremium),
      premiumExpiresAt: user?.premiumExpiresAt || null,
    });
  } catch (err) {
    console.error(`[Fonepay] Verify error for ${transaction.transactionUuid}: ${err.message}`);
    return res.status(502).json({ message: "Failed to verify payment with Fonepay" });
  }
};

// @desc    Cancel a pending Fonepay transaction (checks Fonepay one last time first)
// @route   POST /api/payments/fonepay/cancel/:transactionUuid
// @access  Private
export const cancelFonepayPayment = async (req, res) => {
  const transaction = await Transaction.findOne({
    transactionUuid: req.params.transactionUuid,
    user: req.user.id,
    provider: "fonepay",
  });

  if (!transaction) {
    return res.status(404).json({ message: "Transaction not found" });
  }

  const reason = req.body?.reason || "user";
  const result = await cancelFonepayTransaction(transaction, reason);
  const user = await User.findById(req.user.id).select("isPremium premiumExpiresAt").lean();

  return res.status(200).json({
    status: result.status,
    settledNow: result.settledNow,
    isPremium: Boolean(user?.isPremium),
    premiumExpiresAt: user?.premiumExpiresAt || null,
  });
};
