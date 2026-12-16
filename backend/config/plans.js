import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";
import { invalidateCache } from "../utils/cache.js";

export const DEFAULT_TIERS = [
  {
    slug: "free",
    name: "All-Access",
    description: "Every dating feature unlocked for all members at zero cost.",
    badgeText: "ALL-ACCESS",
    accentColor: "#e63946",
    sortOrder: 0,
    isSystem: true,
    active: true,
  },
  {
    slug: "pro",
    name: "Pro (Legacy)",
    description: "Legacy paid tier merged into the unified All-Access plan.",
    badgeText: "LEGACY",
    accentColor: "#d97706",
    sortOrder: 1,
    isSystem: false,
    active: false,
  },
];

export const DEFAULT_PLANS = [
  {
    planId: "free",
    name: "Soulmate All-Access",
    tier: "free",
    billingInterval: "forever",
    durationDays: 0,
    price: 0,
    currency: "NPR",
    discountPercentage: 0,
    description: "Every core dating feature unlocked for every member—no subscription required.",
    perks: {
      likesPerDay: 9999,
      superLikesPerDay: 5,
      superLikesPerMonth: 150,
      rewindsPerMonth: 9999,
      boostsPerDay: 1,
      seeWhoLikedYou: true,
      priorityMatches: false,
      passportMode: false,
      adFree: true,
    },
    features: [
      { title: "Unlimited Likes", description: "Like as many profiles as you want with zero daily limits", includedInFree: true },
      { title: "5 Daily Super Likes", description: "Stand out on their feed — plus earn bonus Super Likes by inviting friends", includedInFree: true },
      { title: "See Who Liked You", description: "View everyone who already swiped right on you", includedInFree: true },
      { title: "1 Daily Profile Boost", description: "Be a top profile in your area for 30 minutes every 24 hours", includedInFree: true },
      { title: "Unlimited Rewinds", description: "Undo any accidental left swipe with one tap", includedInFree: true },
      { title: "Unlimited Matches & Chat", description: "Message, send voice notes, and video call your matches", includedInFree: true },
      { title: "Ad-Free Experience", description: "Pure, uninterrupted dating with zero ads", includedInFree: true },
    ],
    active: true,
    isPopular: false,
    isDefault: true,
    sortOrder: 0,
  },
];

const LEGACY_DEFAULT_PLAN_IDS = [
  "soulmate_plus_monthly",
  "soulmate_gold_quarterly",
  "soulmate_platinum_annual",
];

let seededPromise = null;

export function ensureDefaultTiersAndPlans() {
  if (!seededPromise) {
    seededPromise = (async () => {
      const tierCount = await PlanTier.countDocuments();
      if (tierCount === 0) {
        await PlanTier.insertMany(DEFAULT_TIERS);
      } else {
        for (const defaultTier of DEFAULT_TIERS) {
          await PlanTier.updateOne(
            { slug: defaultTier.slug },
            { $setOnInsert: defaultTier },
            { upsert: true }
          );
        }
        // Retire legacy pro tier if it was previously active
        await PlanTier.updateOne({ slug: "pro", active: true }, { $set: { active: false } });
      }

      const existingPlans = await Plan.find({}).select("planId perks active").lean();
      const hasOnlyLegacyDefaults =
        existingPlans.length > 0 &&
        existingPlans.every((p) => LEGACY_DEFAULT_PLAN_IDS.includes(p.planId));

      if (existingPlans.length === 0 || hasOnlyLegacyDefaults) {
        if (hasOnlyLegacyDefaults) {
          await Plan.deleteMany({ planId: { $in: LEGACY_DEFAULT_PLAN_IDS } });
        }
        await Plan.insertMany(DEFAULT_PLANS);
      } else {
        const unifiedFree = DEFAULT_PLANS[0];
        const existingFree = existingPlans.find((p) => p.planId === "free");

        // Upgrade legacy limited Free plan in-place to the unified All-Access perks
        if (
          existingFree &&
          (!existingFree.perks?.seeWhoLikedYou ||
            (existingFree.perks?.likesPerDay ?? 0) < 9999 ||
            (existingFree.perks?.boostsPerDay ?? 0) < 1)
        ) {
          await Plan.updateOne(
            { planId: "free" },
            {
              $set: {
                name: unifiedFree.name,
                description: unifiedFree.description,
                perks: unifiedFree.perks,
                features: unifiedFree.features,
                active: true,
                isDefault: true,
              },
            }
          );
        }

        // Deactivate legacy paid plan so only the unified free plan is active
        await Plan.updateMany(
          { planId: { $in: ["pro_monthly", ...LEGACY_DEFAULT_PLAN_IDS] }, active: true },
          { $set: { active: false, isPopular: false } }
        );
        invalidateCache("plans:");
      }
    })().catch((err) => {
      seededPromise = null;
      throw err;
    });
  }
  return seededPromise;
}
