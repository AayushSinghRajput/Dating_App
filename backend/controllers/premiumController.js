import Profile from "../models/profileModel.js";
import User from "../models/userModel.js";
import {
  getUserPlanEntitlements,
  resetIfNewDay,
  UNLIMITED_THRESHOLD,
  BOOST_DURATION_MINUTES,
  BOOST_COOLDOWN_HOURS,
} from "../utils/premium.js";

// @desc    Get the logged-in user's plan status, daily quotas, and bonus Super Likes
// @route   GET /api/premium/status
// @access  Private
export const getPremiumStatus = async (req, res) => {
  const userId = req.user.id;
  const [entitlements, profile, user] = await Promise.all([
    getUserPlanEntitlements(userId),
    Profile.findOne({ user: userId }).select(
      "likesUsedToday likesDate superLikesUsedToday superLikesDate boostedUntil"
    ),
    User.findById(userId).select("bonusSuperLikes").lean(),
  ]);

  if (profile) {
    resetIfNewDay(profile, "likesUsedToday", "likesDate");
    resetIfNewDay(profile, "superLikesUsedToday", "superLikesDate");
  }

  const likesPerDay = entitlements.perks.likesPerDay;
  const hasUnlimitedLikes = likesPerDay >= UNLIMITED_THRESHOLD;
  const superLikeLimit = entitlements.perks.superLikesPerDay;
  const likesUsedToday = profile?.likesUsedToday || 0;
  const superLikesUsedToday = profile?.superLikesUsedToday || 0;
  const dailySuperLikesRemaining = Math.max(0, superLikeLimit - superLikesUsedToday);
  const bonusSuperLikes = Math.max(0, user?.bonusSuperLikes || 0);
  const boostedUntil = profile?.boostedUntil || null;

  res.status(200).json({
    isPremium: entitlements.isPremium,
    currentPlan: entitlements.currentPlan,
    premiumStartedAt: entitlements.premiumStartedAt,
    premiumExpiresAt: entitlements.premiumExpiresAt,
    daysRemaining: entitlements.daysRemaining,
    perks: entitlements.perks,
    likesUsedToday,
    likesRemaining: hasUnlimitedLikes ? null : Math.max(0, likesPerDay - likesUsedToday),
    superLikesUsedToday,
    dailySuperLikesRemaining,
    bonusSuperLikes,
    superLikesRemaining: dailySuperLikesRemaining + bonusSuperLikes,
    boostedUntil,
    boostActive: !!(boostedUntil && boostedUntil > new Date()),
  });
};

// @desc    Activate a temporary discovery boost (once per 24h cooldown window)
// @route   POST /api/premium/boost
// @access  Private
export const activateBoost = async (req, res) => {
  const userId = req.user.id;
  const entitlements = await getUserPlanEntitlements(userId);
  if ((entitlements.perks.boostsPerDay || 0) <= 0) {
    return res.status(403).json({ message: "Profile Boost is currently unavailable on your plan." });
  }

  const profile = await Profile.findOne({ user: userId });
  if (!profile) return res.status(404).json({ message: "Profile not found" });

  const now = new Date();
  if (profile.lastBoostActivatedAt) {
    const cooldownEnds = new Date(
      profile.lastBoostActivatedAt.getTime() + BOOST_COOLDOWN_HOURS * 60 * 60 * 1000
    );
    if (now < cooldownEnds) {
      return res.status(403).json({
        message: "You can only boost once every 24 hours. Try again later.",
        nextAvailableAt: cooldownEnds,
      });
    }
  }

  profile.boostedUntil = new Date(now.getTime() + BOOST_DURATION_MINUTES * 60 * 1000);
  profile.lastBoostActivatedAt = now;
  await profile.save();

  res.status(200).json({ message: "Boost activated!", boostedUntil: profile.boostedUntil });
};
