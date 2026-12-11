import cron from "node-cron";
import Transaction from "../models/transactionModel.js";
import { getFonepayRuntimeState } from "../services/fonepayClient.js";
import { verifyAndSyncFonepayTransaction } from "../services/fonepayService.js";

let isPendingJobRunning = false;
let isLateJobRunning = false;

export async function reconcilePendingFonepayTransactions() {
  if (isPendingJobRunning) return;
  const state = getFonepayRuntimeState();
  if (!state.active) return;

  isPendingJobRunning = true;
  try {
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);

    const pendingList = await Transaction.find({
      provider: "fonepay",
      status: "pending",
      $or: [
        { expiresAt: { $lte: now } },
        { createdAt: { $lte: oneMinuteAgo } },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(50);

    for (const tx of pendingList) {
      const isExpired = tx.expiresAt && tx.expiresAt <= now;
      try {
        // Always check Fonepay one last time before expiring (checkBeforeExpire)
        const result = await verifyAndSyncFonepayTransaction(tx);
        if (result.status === "pending" && isExpired) {
          await Transaction.findOneAndUpdate(
            { _id: tx._id, status: "pending" },
            { $set: { status: "expired" } }
          );
        }
      } catch (err) {
        console.warn(`[Fonepay Cron] Pending check failed for ${tx.transactionUuid}: ${err.message}`);
      }
    }
  } finally {
    isPendingJobRunning = false;
  }
}

export async function reconcileLateFonepayTransactions() {
  if (isLateJobRunning) return;
  const state = getFonepayRuntimeState();
  if (!state.active) return;

  isLateJobRunning = true;
  try {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const candidates = await Transaction.find({
      provider: "fonepay",
      status: { $in: ["expired", "cancelled"] },
      updatedAt: { $gte: since },
    })
      .sort({ updatedAt: -1 })
      .limit(100);

    for (const tx of candidates) {
      try {
        const result = await verifyAndSyncFonepayTransaction(tx);
        if (result.settledNow) {
          console.info(`[Fonepay Cron] Late-success settled for ${tx.transactionUuid}`);
        }
      } catch (err) {
        console.warn(`[Fonepay Cron] Late-success check failed for ${tx.transactionUuid}: ${err.message}`);
      }
    }
  } finally {
    isLateJobRunning = false;
  }
}

export function startFonepayJobs() {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    console.info(`[Fonepay Cron] Jobs not scheduled (${state.reason})`);
    return;
  }

  cron.schedule("* * * * *", () => {
    reconcilePendingFonepayTransactions().catch((err) => {
      console.error("[Fonepay Cron] Pending sweep error:", err.message);
    });
  });

  cron.schedule("0 * * * *", () => {
    reconcileLateFonepayTransactions().catch((err) => {
      console.error("[Fonepay Cron] Late-success sweep error:", err.message);
    });
  });

  console.info("[Fonepay Cron] Scheduled pending (every 1m) and late-success (hourly) jobs.");
}
