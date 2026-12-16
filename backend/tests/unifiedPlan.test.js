import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import User from "../models/userModel.js";
import Profile from "../models/profileModel.js";
import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";
import Notification from "../models/notificationModel.js";
import { DEFAULT_PLANS, DEFAULT_TIERS } from "../config/plans.js";
import {
  BASE_FREE_PERKS,
  BOOST_COOLDOWN_HOURS,
  UNLIMITED_THRESHOLD,
  getUserPlanEntitlements,
} from "../utils/premium.js";
import {
  REFERRAL_BONUS_SUPER_LIKES,
  REFERRED_SIGNUP_BONUS_SUPER_LIKES,
  MAX_REFERRAL_REWARDS,
  applyReferralReward,
} from "../utils/referral.js";
import { activateBoost, getPremiumStatus } from "../controllers/premiumController.js";
import { superLikeProfile } from "../controllers/swipeController.js";
import { invalidateCache } from "../utils/cache.js";

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe("Unified All-Access Plan", () => {
  afterEach(() => {
    mock.restoreAll();
    invalidateCache("plans:");
  });

  it("defines a single active unified free plan with all dating features", () => {
    assert.equal(DEFAULT_PLANS.length, 1);
    const plan = DEFAULT_PLANS[0];
    assert.equal(plan.planId, "free");
    assert.equal(plan.price, 0);
    assert.equal(plan.active, true);
    assert.equal(plan.isDefault, true);
    assert.equal(plan.perks.likesPerDay, UNLIMITED_THRESHOLD);
    assert.equal(plan.perks.superLikesPerDay, 5);
    assert.equal(plan.perks.rewindsPerMonth, UNLIMITED_THRESHOLD);
    assert.equal(plan.perks.boostsPerDay, 1);
    assert.equal(plan.perks.seeWhoLikedYou, true);
    assert.equal(plan.perks.adFree, true);

    const activeTiers = DEFAULT_TIERS.filter((t) => t.active);
    assert.equal(activeTiers.length, 1);
    assert.equal(activeTiers[0].slug, "free");
  });

  it("grants full unified perks to standard free users via getUserPlanEntitlements", async () => {
    mock.method(PlanTier, "countDocuments", async () => 1);
    mock.method(PlanTier, "updateOne", async () => ({ acknowledged: true }));
    mock.method(Plan, "find", () => ({
      select: () => ({
        lean: async () => [{ planId: "free", perks: DEFAULT_PLANS[0].perks, active: true }],
      }),
    }));
    mock.method(Plan, "updateMany", async () => ({ modifiedCount: 0 }));
    mock.method(Plan, "findOne", () => ({
      lean: async () => DEFAULT_PLANS[0],
    }));
    mock.method(User, "findById", () => ({
      select: () => ({
        lean: async () => ({
          _id: "user_1",
          isPremium: false,
          currentPlan: "free",
        }),
      }),
    }));

    const entitlements = await getUserPlanEntitlements("user_1");
    assert.equal(entitlements.currentPlan, "free");
    assert.deepEqual(entitlements.perks, BASE_FREE_PERKS);
    assert.equal(entitlements.perks.seeWhoLikedYou, true);
    assert.equal(entitlements.perks.boostsPerDay, 1);
    assert.equal(entitlements.perks.likesPerDay, UNLIMITED_THRESHOLD);
    assert.equal(entitlements.perks.rewindsPerMonth, UNLIMITED_THRESHOLD);
  });

  it("allows any user to activate Boost once every 24 hours", async () => {
    assert.equal(BOOST_COOLDOWN_HOURS, 24);
    mock.method(PlanTier, "countDocuments", async () => 1);
    mock.method(PlanTier, "updateOne", async () => ({ acknowledged: true }));
    mock.method(Plan, "find", () => ({
      select: () => ({
        lean: async () => [{ planId: "free", perks: DEFAULT_PLANS[0].perks, active: true }],
      }),
    }));
    mock.method(Plan, "updateMany", async () => ({ modifiedCount: 0 }));
    mock.method(Plan, "findOne", () => ({
      lean: async () => DEFAULT_PLANS[0],
    }));
    mock.method(User, "findById", () => ({
      select: () => ({
        lean: async () => ({ _id: "user_boost", isPremium: false, currentPlan: "free" }),
      }),
    }));

    let saved = false;
    const profileDoc = {
      _id: "prof_1",
      user: "user_boost",
      lastBoostActivatedAt: null,
      boostedUntil: null,
      async save() {
        saved = true;
      },
    };
    mock.method(Profile, "findOne", async () => profileDoc);

    const res1 = createMockRes();
    await activateBoost({ user: { id: "user_boost" } }, res1);
    assert.equal(res1.statusCode, 200);
    assert.equal(saved, true);
    assert.ok(res1.body.boostedUntil instanceof Date);

    // Second call within 24 hours must be rejected with cooldown notice
    const res2 = createMockRes();
    await activateBoost({ user: { id: "user_boost" } }, res2);
    assert.equal(res2.statusCode, 403);
    assert.match(res2.body.message, /24 hours/);
  });
});

describe("Repurposed Referrals & Bonus Super Likes", () => {
  afterEach(() => {
    mock.restoreAll();
    invalidateCache("plans:");
  });

  it("grants bonus Super Likes instead of temporary premium on referral", async () => {
    let saved = false;
    const referrerDoc = {
      _id: "ref_1",
      referralCount: 1,
      bonusSuperLikes: 2,
      isPremium: false,
      deviceId: "dev_ref",
      lastIp: "1.1.1.1",
      async save() {
        saved = true;
      },
    };
    mock.method(User, "findById", async () => referrerDoc);

    let inviteeUpdate = null;
    mock.method(User, "updateOne", async (filter, update) => {
      inviteeUpdate = { filter, update };
      return { modifiedCount: 1 };
    });

    const result = await applyReferralReward(
      "ref_1",
      { deviceId: "dev_new", ip: "2.2.2.2" },
      "new_user_1"
    );

    assert.equal(saved, true);
    assert.equal(result.rewarded, true);
    assert.equal(referrerDoc.isPremium, false);
    assert.equal(referrerDoc.referralCount, 2);
    assert.equal(referrerDoc.bonusSuperLikes, 2 + REFERRAL_BONUS_SUPER_LIKES);
    assert.deepEqual(inviteeUpdate, {
      filter: { _id: "new_user_1" },
      update: { $inc: { bonusSuperLikes: REFERRED_SIGNUP_BONUS_SUPER_LIKES } },
    });
  });

  it("blocks self-referrals from same IP or device and stops at MAX_REFERRAL_REWARDS", async () => {
    const referrerSameIp = {
      _id: "ref_2",
      referralCount: 0,
      bonusSuperLikes: 0,
      lastIp: "9.9.9.9",
      async save() {
        throw new Error("Should not save on same IP");
      },
    };
    mock.method(User, "findById", async () => referrerSameIp);
    const blocked = await applyReferralReward("ref_2", { ip: "9.9.9.9" }, "new_user_2");
    assert.equal(blocked.rewarded, false);

    const maxedReferrer = {
      _id: "ref_3",
      referralCount: MAX_REFERRAL_REWARDS,
      bonusSuperLikes: 50,
      async save() {
        throw new Error("Should not save past max referrals");
      },
    };
    mock.method(User, "findById", async () => maxedReferrer);
    const capped = await applyReferralReward("ref_3", { ip: "8.8.8.8" }, "new_user_3");
    assert.equal(capped.rewarded, false);
  });

  it("combines daily and bonus Super Likes in status and consumes bonus after daily exhaustion", async () => {
    mock.method(PlanTier, "countDocuments", async () => 1);
    mock.method(PlanTier, "updateOne", async () => ({ acknowledged: true }));
    mock.method(Plan, "find", () => ({
      select: () => ({
        lean: async () => [{ planId: "free", perks: DEFAULT_PLANS[0].perks, active: true }],
      }),
    }));
    mock.method(Plan, "updateMany", async () => ({ modifiedCount: 0 }));
    mock.method(Plan, "findOne", () => ({
      lean: async () => DEFAULT_PLANS[0],
    }));

    mock.method(User, "findById", () => {
      const userObj = {
        _id: "user_sl",
        username: "tester",
        bonusSuperLikes: 3,
        isPremium: false,
        currentPlan: "free",
        notificationPreferences: { super_like: false },
      };
      return {
        select: () => Object.assign(Promise.resolve(userObj), { lean: async () => userObj }),
      };
    });
    mock.method(Notification, "create", async (doc) => doc);

    const today = new Date();
    mock.method(Profile, "findOne", (query) => {
      const doc = {
        _id: "prof_sl",
        user: "user_sl",
        likesUsedToday: 0,
        likesDate: today,
        superLikesUsedToday: 5,
        superLikesDate: today,
        boostedUntil: null,
        isModified: () => false,
      };
      if (query && !Object.prototype.hasOwnProperty.call(doc, "select")) {
        return Object.assign(Promise.resolve(doc), {
          select: async () => doc,
        });
      }
      return doc;
    });

    const statusRes = createMockRes();
    await getPremiumStatus({ user: { id: "user_sl" } }, statusRes);
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.body.dailySuperLikesRemaining, 0);
    assert.equal(statusRes.body.bonusSuperLikes, 3);
    assert.equal(statusRes.body.superLikesRemaining, 3);
    assert.equal(statusRes.body.likesRemaining, null);

    // Exhausted daily quota -> falls back to User.bonusSuperLikes
    let callCount = 0;
    mock.method(Profile, "findOneAndUpdate", async () => {
      callCount += 1;
      // First call (daily quota filter) misses because superLikesUsedToday === 5;
      // second call (bonus fallback) succeeds.
      if (callCount === 1) return null;
      return { _id: "prof_sl", user: "user_sl", lastSwipe: {} };
    });
    mock.method(User, "findOneAndUpdate", async () => ({ _id: "user_sl", bonusSuperLikes: 2 }));
    mock.method(Profile, "findById", () => ({
      likes: [],
      user: "target_user",
    }));

    const swipeRes = createMockRes();
    await superLikeProfile(
      { user: { id: "user_sl" }, body: { targetProfileId: "target_prof" }, app: { get: () => null } },
      swipeRes
    );
    assert.equal(swipeRes.statusCode, 200);
    assert.equal(callCount, 2);

    // Both daily and bonus exhausted -> 403 limitReached
    mock.method(Profile, "findOneAndUpdate", async () => null);
    mock.method(User, "findOneAndUpdate", async () => null);
    const emptyRes = createMockRes();
    await superLikeProfile(
      { user: { id: "user_sl" }, body: { targetProfileId: "target_prof" }, app: { get: () => null } },
      emptyRes
    );
    assert.equal(emptyRes.statusCode, 403);
    assert.equal(emptyRes.body.limitReached, true);
  });
});
