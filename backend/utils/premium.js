import Plan from "../models/planModel.js";
import { ensureDefaultTiersAndPlans } from "../config/plans.js";
import { getOrFetch } from "./cache.js";

const PLANS_CACHE_TTL_MS = 10 * 60 * 1000;

export const UNLIMITED_THRESHOLD = 9999;
export const FREE_DAILY_LIKES = UNLIMITED_THRESHOLD;
export const FREE_DAILY_SUPER_LIKES = 5;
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

function mergePerks(basePerks = {}, planPerks = {}) {
  return {
    likesPerDay: Math.max(
      Number(basePerks.likesPerDay ?? BASE_FREE_PERKS.likesPerDay),
      Number(planPerks.likesPerDay ?? 0)
    ),
    superLikesPerDay: Math.max(
      Number(basePerks.superLikesPerDay ?? BASE_FREE_PERKS.superLikesPerDay),
      Number(planPerks.superLikesPerDay ?? 0)
    ),
    superLikesPerMonth: Math.max(
      Number(basePerks.superLikesPerMonth ?? BASE_FREE_PERKS.superLikesPerMonth),
      Number(planPerks.superLikesPerMonth ?? 0)
    ),
    rewindsPerMonth: Math.max(
      Number(basePerks.rewindsPerMonth ?? BASE_FREE_PERKS.rewindsPerMonth),
      Number(planPerks.rewindsPerMonth ?? 0)
    ),
    boostsPerDay: Math.max(
      Number(basePerks.boostsPerDay ?? BASE_FREE_PERKS.boostsPerDay),
      Number(planPerks.boostsPerDay ?? 0)
    ),
    seeWhoLikedYou: Boolean(basePerks.seeWhoLikedYou || planPerks.seeWhoLikedYou),
    priorityMatches: Boolean(basePerks.priorityMatches || planPerks.priorityMatches),
    passportMode: Boolean(basePerks.passportMode || planPerks.passportMode),
    adFree: Boolean(basePerks.adFree || planPerks.adFree),
  };
}

/**
 * Resolves the unified Soulmate All-Access entitlements for every member.
 */
export async function getUserPlanEntitlements() {
  await ensureDefaultTiersAndPlans();

  const freePlan = await getOrFetch(
    "plans:free",
    () =>
      Plan.findOne({
        $or: [{ planId: "free" }, { tier: "free", isDefault: true }],
      }).lean(),
    { ttlMs: PLANS_CACHE_TTL_MS }
  );

  const perks = mergePerks(BASE_FREE_PERKS, freePlan?.perks || {});

  return {
    currentPlan: "free",
    perks,
  };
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
