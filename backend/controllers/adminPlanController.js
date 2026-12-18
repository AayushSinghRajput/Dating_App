import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";
import { ensureDefaultTiersAndPlans } from "../config/plans.js";
import { getOrFetch } from "../utils/cache.js";

const ACTIVE_PLANS_TTL_MS = 10 * 60 * 1000;

// @desc    Client-facing endpoint to fetch the active unified plan
// @route   GET /api/plans/active
// @access  Public
export const getActivePlans = async (req, res) => {
  const payload = await getOrFetch(
    "plans:active",
    async () => {
      await ensureDefaultTiersAndPlans();
      const [plans, tiers] = await Promise.all([
        Plan.find({ active: true }).sort({ sortOrder: 1, price: 1 }).lean(),
        PlanTier.find({ active: true }).sort({ sortOrder: 1, createdAt: 1 }).lean(),
      ]);
      return { plans, tiers };
    },
    { ttlMs: ACTIVE_PLANS_TTL_MS }
  );
  res.status(200).json(payload);
};
