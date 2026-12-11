import crypto from "crypto";
import Transaction from "../models/transactionModel.js";
import { getFonepayEnvConfig } from "../config/payment.js";
import { getFonepayRuntimeState, getQrStatus } from "./fonepayClient.js";
import { grantPremium } from "../utils/paymentHelpers.js";

const VALID_CANCEL_REASONS = new Set(["user", "back", "closed"]);

export function generateFonepayTransactionId(prefix = "SLFP") {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(6).toString("hex").toUpperCase();
  return `${prefix}${ts}${rand}`.slice(0, 30);
}

function to2dp(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(2) : null;
}

/**
 * Checks Fonepay status for a transaction and validates prn, merchantCode, and 2dp amounts.
 * Returns { outcome: "SUCCESS" | "FAILED" | "PENDING", traceId?: string, reason?: string }.
 */
export async function checkFonepayStatus(transaction) {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    return { outcome: "PENDING", reason: "fonepay_disabled" };
  }

  const res = await getQrStatus({ referenceLabel: transaction.transactionUuid });
  const expectedPrn = transaction.providerMeta?.prn || transaction.transactionUuid;
  const expectedTerminal = transaction.providerMeta?.terminalId || state.cfg.terminalId;

  if (String(res?.prn || "") !== String(expectedPrn)) {
    console.warn(`[Fonepay] PRN mismatch for ${transaction.transactionUuid}`);
    return { outcome: "PENDING", reason: "prn_mismatch" };
  }

  if (String(res?.merchantCode || "") !== String(expectedTerminal)) {
    console.warn(`[Fonepay] merchantCode mismatch for ${transaction.transactionUuid}`);
    return { outcome: "PENDING", reason: "merchant_mismatch" };
  }

  const statusStr = String(res?.paymentStatus || "").trim().toLowerCase();
  if (statusStr === "success") {
    const expectedAmt = to2dp(transaction.amount);
    const reqAmt = to2dp(res?.requestedAmount);
    const totalAmt = to2dp(res?.totalTransactionAmount);

    if (!expectedAmt || reqAmt !== expectedAmt || totalAmt !== expectedAmt) {
      console.warn(
        `[Fonepay] Amount mismatch for ${transaction.transactionUuid}: expected=${expectedAmt}, req=${reqAmt}, total=${totalAmt}`
      );
      return { outcome: "PENDING", reason: "amount_mismatch" };
    }

    return {
      outcome: "SUCCESS",
      traceId: res?.fonepayTraceId ? String(res.fonepayTraceId) : undefined,
    };
  }

  if (statusStr === "failed") {
    return { outcome: "FAILED" };
  }

  return { outcome: "PENDING" };
}

/**
 * Atomically transitions pending/expired/cancelled -> completed and grants premium only once.
 */
export async function settleFonepaySuccess(transactionUuid, fonepayTraceId) {
  const update = {
    status: "completed",
    settledAt: new Date(),
  };
  if (fonepayTraceId) {
    update.providerRef = fonepayTraceId;
  }

  const won = await Transaction.findOneAndUpdate(
    {
      transactionUuid,
      status: { $in: ["pending", "expired", "cancelled"] },
    },
    { $set: update },
    { new: true }
  );

  if (won) {
    await grantPremium(won.user);
    return { settledNow: true, transaction: won };
  }

  const existing = await Transaction.findOne({ transactionUuid });
  return { settledNow: false, transaction: existing };
}

export async function markFonepayFailed(transactionUuid) {
  return Transaction.findOneAndUpdate(
    { transactionUuid, status: "pending" },
    { $set: { status: "failed" } },
    { new: true }
  );
}

/**
 * Verifies a Fonepay transaction against Fonepay and settles/updates DB state.
 */
export async function verifyAndSyncFonepayTransaction(transaction) {
  if (transaction.status === "completed" || transaction.status === "failed") {
    return { status: transaction.status, settledNow: false, transaction };
  }

  const check = await checkFonepayStatus(transaction);
  if (check.outcome === "SUCCESS") {
    const { settledNow, transaction: updated } = await settleFonepaySuccess(
      transaction.transactionUuid,
      check.traceId
    );
    return { status: "completed", settledNow, transaction: updated };
  }

  if (check.outcome === "FAILED" && transaction.status === "pending") {
    const updated = await markFonepayFailed(transaction.transactionUuid);
    return { status: "failed", settledNow: false, transaction: updated || transaction };
  }

  return { status: transaction.status, settledNow: false, transaction };
}

/**
 * Cancels a pending Fonepay transaction after checking Fonepay one last time.
 * Idempotent: does nothing if the transaction is no longer pending.
 */
export async function cancelFonepayTransaction(transaction, reason = "user") {
  if (transaction.status !== "pending") {
    return { status: transaction.status, settledNow: false, transaction };
  }

  try {
    const check = await checkFonepayStatus(transaction);
    if (check.outcome === "SUCCESS") {
      const { settledNow, transaction: settledTx } = await settleFonepaySuccess(
        transaction.transactionUuid,
        check.traceId
      );
      return { status: "completed", settledNow, transaction: settledTx };
    }
  } catch (err) {
    console.warn(`[Fonepay] Pre-cancel status check failed for ${transaction.transactionUuid}: ${err.message}`);
  }

  const cleanReason = VALID_CANCEL_REASONS.has(reason) ? reason : "user";
  const cancelled = await Transaction.findOneAndUpdate(
    { transactionUuid: transaction.transactionUuid, status: "pending" },
    { $set: { status: "cancelled", cancelReason: cleanReason } },
    { new: true }
  );

  if (cancelled) {
    return { status: "cancelled", settledNow: false, transaction: cancelled };
  }

  const latest = await Transaction.findOne({ transactionUuid: transaction.transactionUuid });
  return { status: latest?.status || transaction.status, settledNow: false, transaction: latest || transaction };
}

export function computeFonepayExpiresAt() {
  const { pendingTimeoutMinutes } = getFonepayEnvConfig();
  return new Date(Date.now() + pendingTimeoutMinutes * 60 * 1000);
}
