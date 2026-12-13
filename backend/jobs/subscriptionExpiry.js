import cron from "node-cron";
import User from "../models/userModel.js";

let isExpiryJobRunning = false;

/**
 * Automatically downgrades any user whose paid subscription has passed its
 * premiumExpiresAt timestamp back to the Free plan.
 */
export async function expireOverdueSubscriptions() {
  if (isExpiryJobRunning) return { modifiedCount: 0 };
  isExpiryJobRunning = true;
  try {
    const now = new Date();
    const result = await User.updateMany(
      {
        isPremium: true,
        premiumExpiresAt: { $lte: now },
      },
      {
        $set: {
          isPremium: false,
          currentPlan: "free",
        },
      }
    );
    if (result.modifiedCount > 0) {
      console.info(`[Subscription Expiry] Downgraded ${result.modifiedCount} expired Pro user(s) to Free.`);
    }
    return result;
  } catch (err) {
    console.error(`[Subscription Expiry] Job failed: ${err.message}`);
    return { modifiedCount: 0 };
  } finally {
    isExpiryJobRunning = false;
  }
}

export function startSubscriptionExpiryJob() {
  // Run once on startup (with a short delay for DB connection) and then every hour
  setTimeout(() => {
    expireOverdueSubscriptions();
  }, 5000).unref();

  cron.schedule("0 * * * *", () => {
    expireOverdueSubscriptions();
  });
}
