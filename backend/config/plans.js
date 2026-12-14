import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";

export const DEFAULT_TIERS = [
  {
    slug: "free",
    name: "Free",
    description: "Core dating experience with daily swipe limits.",
    badgeText: "FREE",
    accentColor: "#64748b",
    sortOrder: 0,
    isSystem: true,
    active: true,
  },
  {
    slug: "pro",
    name: "Pro",
    description: "Full access to all Free features plus unlimited swipes and priority visibility.",
    badgeText: "MOST POPULAR",
    accentColor: "#d97706",
    sortOrder: 1,
    isSystem: false,
    active: true,
  },
];

export const DEFAULT_PLANS = [
  {
    planId: "free",
    name: "Soulmate Free",
    tier: "free",
    billingInterval: "forever",
    durationDays: 0,
    price: 0,
    currency: "NPR",
    discountPercentage: 0,
    description: "Start matching and chatting with people near you.",
    perks: {
      likesPerDay: 20,
      superLikesPerDay: 1,
      superLikesPerMonth: 30,
      rewindsPerMonth: 0,
      boostsPerDay: 0,
      seeWhoLikedYou: false,
      priorityMatches: false,
      passportMode: false,
      adFree: false,
    },
    features: [
      { title: "20 Daily Likes", description: "Fresh likes reset every day at midnight", includedInFree: true },
      { title: "1 Daily Super Like", description: "Stand out once a day before matching", includedInFree: true },
      { title: "Unlimited Matches & Chat", description: "Message your matches anytime for free", includedInFree: true },
      { title: "Basic Discovery Filters", description: "Filter by age, distance, and preferences", includedInFree: true },
    ],
    active: true,
    isPopular: false,
    isDefault: true,
    sortOrder: 0,
  },
  {
    planId: "pro_monthly",
    name: "Soulmate Pro",
    tier: "pro",
    billingInterval: "monthly",
    durationDays: 30,
    price: 500,
    currency: "NPR",
    discountPercentage: 0,
    description: "30 days of unlimited likes, boosts, and full visibility.",
    perks: {
      likesPerDay: 9999,
      superLikesPerDay: 5,
      superLikesPerMonth: 150,
      rewindsPerMonth: 9999,
      boostsPerDay: 1,
      seeWhoLikedYou: true,
      priorityMatches: true,
      passportMode: false,
      adFree: true,
    },
    features: [
      { title: "Unlimited Likes", description: "Like as many profiles as you want with zero daily limits", includedInFree: false },
      { title: "5 Super Likes Daily", description: "5x more chances to stand out on their feed", includedInFree: false },
      { title: "See Who Liked You", description: "View everyone who already swiped right on you", includedInFree: false },
      { title: "1 Daily Profile Boost", description: "Be a top profile in your area for 30 minutes", includedInFree: false },
      { title: "Unlimited Rewinds", description: "Undo any accidental left swipe with one tap", includedInFree: false },
      { title: "Ad-Free Experience", description: "Pure, uninterrupted dating with priority placement", includedInFree: false },
    ],
    active: true,
    isPopular: true,
    isDefault: false,
    sortOrder: 1,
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
      }

      const existingPlans = await Plan.find({}).select("planId").lean();
      const hasOnlyLegacyDefaults =
        existingPlans.length > 0 &&
        existingPlans.every((p) => LEGACY_DEFAULT_PLAN_IDS.includes(p.planId));

      if (existingPlans.length === 0 || hasOnlyLegacyDefaults) {
        if (hasOnlyLegacyDefaults) {
          await Plan.deleteMany({ planId: { $in: LEGACY_DEFAULT_PLAN_IDS } });
        }
        await Plan.insertMany(DEFAULT_PLANS);
      } else {
        await Plan.updateMany(
          { "features.title": "Unlimited Right Swipes" },
          { $set: { "features.$[elem].title": "Unlimited Likes" } },
          { arrayFilters: [{ "elem.title": "Unlimited Right Swipes" }] }
        );
      }
    })().catch((err) => {
      seededPromise = null;
      throw err;
    });
  }
  return seededPromise;
}
