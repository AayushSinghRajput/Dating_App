import User from "../models/userModel.js";
import Plan from "../models/planModel.js";
import { ensureDefaultTiersAndPlans } from "../config/plans.js";
import { getOrFetch } from "./cache.js";

const PLANS_CACHE_TTL_MS = 10 * 60 * 1000;

export const UNLIMITED_THRESHOLD = 9999;
export const FREE_DAILY_LIKES = UNLIMITED_THRESHOLD;
export const FREE_DAILY_SUPER_LIKES = 5;
export const PREMIUM_DAILY_SUPER_LIKES = 5;
export const BOOST_DURATION_MINUTES = 30;
export const BOOST_COOLDOWN_HOURS = 24;

export const BASE_FREE_PERKS = {
  likesPerDay: FREE_DAILY_LIKES,
  superLikesPerDay: FREE_DAILY_SUPER_LIKES,
  superLikesPerMonth: 150,
  rewindsPerMonth: UNLIMITED_THRESHOLD,
  boostsPerDay: 1,
  seeWhoLikedYou: true,
  priorityMatches: false,
  passportMode: false,
  adFree: true,
};

function mergePerks(freePerks = {}, paidPerks = {}) {
  return {
    likesPerDay: Math.max(
      Number(freePerks.likesPerDay ?? BASE_FREE_PERKS.likesPerDay),
      Number(paidPerks.likesPerDay ?? 0)
    ),
    superLikesPerDay: Math.max(
      Number(freePerks.superLikesPerDay ?? BASE_FREE_PERKS.superLikesPerDay),
      Number(paidPerks.superLikesPerDay ?? 0)
    ),
    superLikesPerMonth: Math.max(
      Number(freePerks.superLikesPerMonth ?? BASE_FREE_PERKS.superLikesPerMonth),
      Number(paidPerks.superLikesPerMonth ?? 0)
    ),
    rewindsPerMonth: Math.max(
      Number(freePerks.rewindsPerMonth ?? BASE_FREE_PERKS.rewindsPerMonth),
      Number(paidPerks.rewindsPerMonth ?? 0)
    ),
    boostsPerDay: Math.max(
      Number(freePerks.boostsPerDay ?? BASE_FREE_PERKS.boostsPerDay),
      Number(paidPerks.boostsPerDay ?? 0)
    ),
    seeWhoLikedYou: Boolean(freePerks.seeWhoLikedYou || paidPerks.seeWhoLikedYou),
    priorityMatches: Boolean(freePerks.priorityMatches || paidPerks.priorityMatches),
    passportMode: Boolean(freePerks.passportMode || paidPerks.passportMode),
    adFree: Boolean(freePerks.adFree || paidPerks.adFree),
  };
}

/**
 * Resolves the user's active subscription state and effective perks.
 * - Automatically downgrades expired Pro/paid users back to Free.
 * - Paid plans always inherit all Free plan perks plus their own perks.
 */
export async function getUserPlanEntitlements(userId) {
  await ensureDefaultTiersAndPlans();

  const user = await User.findById(userId)
    .select("isPremium currentPlan premiumStartedAt premiumExpiresAt")
    .lean();

  const freePlan = await getOrFetch(
    "plans:free",
    () =>
      Plan.findOne({
        $or: [{ planId: "free" }, { tier: "free", isDefault: true }],
      }).lean(),
    { ttlMs: PLANS_CACHE_TTL_MS }
  );

  const freePerks = mergePerks(BASE_FREE_PERKS, freePlan?.perks || {});

  if (!user) {
    return {
      isPremium: false,
      currentPlan: "free",
      premiumStartedAt: null,
      premiumExpiresAt: null,
      daysRemaining: 0,
      perks: freePerks,
    };
  }

  const now = new Date();
  const isExpired = Boolean(
    user.isPremium && user.premiumExpiresAt && new Date(user.premiumExpiresAt) <= now
  );

  if (isExpired) {
    await User.updateOne(
      { _id: userId },
      { $set: { isPremium: false, currentPlan: "free" } }
    );
    return {
      isPremium: false,
      currentPlan: "free",
      premiumStartedAt: user.premiumStartedAt || null,
      premiumExpiresAt: user.premiumExpiresAt || null,
      daysRemaining: 0,
      perks: freePerks,
    };
  }

  if (!user.isPremium) {
    return {
      isPremium: false,
      currentPlan: "free",
      premiumStartedAt: null,
      premiumExpiresAt: null,
      daysRemaining: 0,
      perks: freePerks,
    };
  }

  const subscribedPlanId = user.currentPlan && user.currentPlan !== "free" ? user.currentPlan : "pro_monthly";
  let paidPlan = await getOrFetch(
    `plans:byId:${subscribedPlanId}`,
    () => Plan.findOne({ planId: subscribedPlanId }).lean(),
    { ttlMs: PLANS_CACHE_TTL_MS }
  );
  if (!paidPlan) {
    paidPlan = await getOrFetch(
      "plans:defaultPaid",
      () => Plan.findOne({ tier: { $ne: "free" }, active: true }).sort({ price: 1 }).lean(),
      { ttlMs: PLANS_CACHE_TTL_MS }
    );
  }

  const mergedPerks = mergePerks(freePerks, paidPlan?.perks || {
    likesPerDay: UNLIMITED_THRESHOLD,
    superLikesPerDay: PREMIUM_DAILY_SUPER_LIKES,
    rewindsPerMonth: UNLIMITED_THRESHOLD,
    boostsPerDay: 1,
    seeWhoLikedYou: true,
    priorityMatches: true,
    adFree: true,
  });

  const daysRemaining = user.premiumExpiresAt
    ? Math.max(0, Math.ceil((new Date(user.premiumExpiresAt).getTime() - now.getTime()) / (24 * 60 * 60 * 1000)))
    : 0;

  return {
    isPremium: true,
    currentPlan: paidPlan?.planId || subscribedPlanId,
    premiumStartedAt: user.premiumStartedAt || null,
    premiumExpiresAt: user.premiumExpiresAt || null,
    daysRemaining,
    perks: mergedPerks,
  };
}

export async function isUserPremium(userId) {
  const entitlements = await getUserPlanEntitlements(userId);
  return entitlements.isPremium;
}

// Resets a daily usage counter back to 0 the first time it's touched on a new
// calendar day, so callers don't need their own day-boundary bookkeeping.
export function resetIfNewDay(doc, usedField, dateField) {
  const today = new Date();
  const lastDate = doc[dateField];
  if (!lastDate || lastDate.toDateString() !== today.toDateString()) {
    doc[usedField] = 0;
    doc[dateField] = today;
  }
}
