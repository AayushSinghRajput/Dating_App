import crypto from "crypto";
import User from "../models/userModel.js";

export const REFERRAL_BONUS_SUPER_LIKES = 5;
export const REFERRED_SIGNUP_BONUS_SUPER_LIKES = 5;
export const MAX_REFERRAL_REWARDS = 10;

export async function generateUniqueReferralCode() {
  let code;
  let exists = true;
  while (exists) {
    code = crypto.randomBytes(4).toString("hex").toUpperCase();
    exists = await User.exists({ referralCode: code });
  }
  return code;
}

// Grants bonus Super Likes to the referrer (and the new user when supplied) for
// each successful referral. Blocks self-referrals from the same device/IP and
// caps total referral rewards per referrer.
export async function applyReferralReward(referrerId, newSignupMeta = {}, newUserId = null) {
  const referrer = await User.findById(referrerId);
  if (!referrer) return { rewarded: false };

  if ((referrer.referralCount || 0) >= MAX_REFERRAL_REWARDS) {
    return { rewarded: false };
  }

  const { deviceId, hardwareFingerprint, ip } = newSignupMeta;
  if (
    (deviceId && referrer.deviceId && referrer.deviceId === deviceId) ||
    (hardwareFingerprint && referrer.hardwareFingerprint && referrer.hardwareFingerprint === hardwareFingerprint) ||
    (ip && referrer.lastIp && referrer.lastIp === ip)
  ) {
    return { rewarded: false };
  }

  referrer.bonusSuperLikes = (referrer.bonusSuperLikes || 0) + REFERRAL_BONUS_SUPER_LIKES;
  referrer.referralCount = (referrer.referralCount || 0) + 1;
  await referrer.save();

  if (newUserId) {
    await User.updateOne(
      { _id: newUserId },
      { $inc: { bonusSuperLikes: REFERRED_SIGNUP_BONUS_SUPER_LIKES } }
    );
  }

  return {
    rewarded: true,
    referrerBonus: REFERRAL_BONUS_SUPER_LIKES,
    inviteeBonus: newUserId ? REFERRED_SIGNUP_BONUS_SUPER_LIKES : 0,
  };
}
