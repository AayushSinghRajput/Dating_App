import User from "../models/userModel.js";
import {
  generateUniqueReferralCode,
  REFERRAL_BONUS_SUPER_LIKES,
  REFERRED_SIGNUP_BONUS_SUPER_LIKES,
  MAX_REFERRAL_REWARDS,
} from "../utils/referral.js";

// @desc    Get the logged-in user's referral code and Super Like bonus stats
// @route   GET /api/referrals/me
// @access  Private
export const getReferralInfo = async (req, res) => {
  const user = await User.findById(req.user.id).select("referralCode referralCount bonusSuperLikes");

  // Backfill for accounts created before the referral program existed.
  if (!user.referralCode) {
    user.referralCode = await generateUniqueReferralCode();
    await user.save();
  }

  const referralCount = user.referralCount || 0;

  res.status(200).json({
    referralCode: user.referralCode,
    referralCount,
    bonusSuperLikes: user.bonusSuperLikes || 0,
    bonusPerReferral: REFERRAL_BONUS_SUPER_LIKES,
    inviteeBonus: REFERRED_SIGNUP_BONUS_SUPER_LIKES,
    bonusSuperLikesEarned: referralCount * REFERRAL_BONUS_SUPER_LIKES,
    maxReferralRewards: MAX_REFERRAL_REWARDS,
  });
};
