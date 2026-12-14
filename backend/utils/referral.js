import crypto from "crypto";
import User from "../models/userModel.js";

const REFERRAL_PREMIUM_DAYS = 3;
const MAX_REFERRAL_REWARDS = 10;

export async function generateUniqueReferralCode() {
  let code;
  let exists = true;
  while (exists) {
    code = crypto.randomBytes(4).toString("hex").toUpperCase();
    exists = await User.exists({ referralCode: code });
  }
  return code;
}

// Grants the referrer a short premium extension for each successful referral,
// stacking on top of any remaining premium time they already have.
// Blocks self-referrals from the same device/IP and caps total referral rewards.
export async function applyReferralReward(referrerId, newSignupMeta = {}) {
  const referrer = await User.findById(referrerId);
  if (!referrer) return;

  if ((referrer.referralCount || 0) >= MAX_REFERRAL_REWARDS) return;

  const { deviceId, hardwareFingerprint, ip } = newSignupMeta;
  if (
    (deviceId && referrer.deviceId && referrer.deviceId === deviceId) ||
    (hardwareFingerprint && referrer.hardwareFingerprint && referrer.hardwareFingerprint === hardwareFingerprint) ||
    (ip && referrer.lastIp && referrer.lastIp === ip)
  ) {
    return;
  }

  const now = new Date();
  const currentExpiry =
    referrer.premiumExpiresAt && referrer.premiumExpiresAt > now
      ? referrer.premiumExpiresAt
      : now;

  referrer.premiumExpiresAt = new Date(
    currentExpiry.getTime() + REFERRAL_PREMIUM_DAYS * 24 * 60 * 60 * 1000
  );
  referrer.isPremium = true;
  referrer.referralCount = (referrer.referralCount || 0) + 1;
  await referrer.save();
}
