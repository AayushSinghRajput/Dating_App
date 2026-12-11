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

function formatQrSessionResponse(transaction, qr = {}) {
  const meta = transaction.providerMeta || {};
  return {
    transactionUuid: transaction.transactionUuid,
    amount: transaction.amount,
    currency: transaction.currency || "NPR",
    expiresAt: transaction.expiresAt,
    qrMessage: qr.qrMessage || meta.qrMessage || "",
    qrString: qr.qrString || meta.qrString || qr.qrMessage || meta.qrMessage || "",
    websocketUrl: qr.websocketUrl ?? meta.websocketUrl ?? null,
    qrDisplayName: qr.qrDisplayName || meta.qrDisplayName || "Soulmate",
  };
}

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

  const rawIdempotencyKey =
    (typeof req.get === "function" ? req.get("idempotency-key") : null) ||
    req.headers?.["idempotency-key"] ||
    req.body?.idempotencyKey;
  const idempotencyKey =
    typeof rawIdempotencyKey === "string" ? rawIdempotencyKey.trim().slice(0, 128) : "";

  if (idempotencyKey) {
    const existing = await Transaction.findOne({
      user: userId,
      provider: "fonepay",
      idempotencyKey,
    });
    if (existing) {
      if (existing.status === "failed") {
        return res.status(409).json({
          message: "Previous payment initiation with this idempotency key failed. Please use a new key.",
        });
      }
      if (!existing.providerMeta?.qrMessage) {
        return res.status(409).json({
          message: "Payment initiation is already in progress for this idempotency key.",
        });
      }
      return res.status(200).json(formatQrSessionResponse(existing));
    }
  }

  const transactionUuid = generateFonepayTransactionId("SLFP");
  const expiresAt = computeFonepayExpiresAt();

  let transaction;
  try {
    transaction = await Transaction.create({
      user: userId,
      provider: "fonepay",
      plan,
      amount,
      currency: "NPR",
      status: "pending",
      transactionUuid,
      expiresAt,
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
  } catch (err) {
    if (err?.code === 11000 && idempotencyKey) {
      const existing = await Transaction.findOne({
        user: userId,
        provider: "fonepay",
        idempotencyKey,
      });
      if (existing?.providerMeta?.qrMessage) {
        return res.status(200).json(formatQrSessionResponse(existing));
      }
      return res.status(409).json({
        message: "Payment initiation is already in progress for this idempotency key.",
      });
    }
    throw err;
  }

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
      qrMessage: qr.qrMessage,
      qrString: qr.qrString,
    };
    await transaction.save();

    return res.status(201).json(formatQrSessionResponse(transaction, qr));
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
