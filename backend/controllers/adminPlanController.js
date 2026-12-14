import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";
import { ensureDefaultTiersAndPlans } from "../config/plans.js";
import { logAdminAction } from "../utils/auditLogger.js";
import { getOrFetch, invalidateCache } from "../utils/cache.js";

const ACTIVE_PLANS_TTL_MS = 10 * 60 * 1000;

// ============================================================================
// PLAN TIER MASTER CRUD
// ============================================================================

// @desc    List all plan tiers (master table)
// @route   GET /api/admin/plan-tiers
// @access  Private/Admin
export const listPlanTiers = async (req, res) => {
  await ensureDefaultTiersAndPlans();
  const tiers = await PlanTier.find({}).sort({ sortOrder: 1, createdAt: 1 }).lean();
  res.status(200).json({ tiers });
};

// @desc    Create a new plan tier in the master table
// @route   POST /api/admin/plan-tiers
// @access  Private/Admin
export const createPlanTier = async (req, res) => {
  const { slug, name, description = "", badgeText = "", accentColor = "#e63946", sortOrder = 0, active = true } = req.body;

  if (!slug || !name) {
    return res.status(400).json({ message: "Tier slug and name are required" });
  }

  const normalizedSlug = String(slug)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");

  if (!normalizedSlug) {
    return res.status(400).json({ message: "Tier slug must contain alphanumeric characters" });
  }

  const existing = await PlanTier.findOne({ slug: normalizedSlug });
  if (existing) {
    return res.status(400).json({ message: `Plan tier "${normalizedSlug}" already exists.` });
  }

  const tier = await PlanTier.create({
    slug: normalizedSlug,
    name: String(name).trim(),
    description: String(description || "").trim(),
    badgeText: String(badgeText || "").trim(),
    accentColor: String(accentColor || "#e63946").trim(),
    sortOrder: Number(sortOrder) || 0,
    isSystem: false,
    active: Boolean(active),
  });

  await logAdminAction({
    adminId: req.user._id,
    action: "CREATE_PLAN_TIER",
    targetType: "PlanTier",
    details: { slug: tier.slug, name: tier.name },
    req,
  });

  invalidateCache("plans:");
  res.status(201).json({ message: "Plan tier created", tier });
};

// @desc    Update a plan tier
// @route   PATCH /api/admin/plan-tiers/:id
// @access  Private/Admin
export const updatePlanTier = async (req, res) => {
  const { id } = req.params;
  const updates = { ...req.body };
  delete updates.isSystem;
  delete updates.slug; // Keep slug stable so existing plans stay linked

  const tier = await PlanTier.findByIdAndUpdate(id, updates, { new: true });
  if (!tier) return res.status(404).json({ message: "Plan tier not found" });

  await logAdminAction({
    adminId: req.user._id,
    action: "UPDATE_PLAN_TIER",
    targetType: "PlanTier",
    details: { slug: tier.slug, name: tier.name, active: tier.active },
    req,
  });

  invalidateCache("plans:");
  res.status(200).json({ message: "Plan tier updated", tier });
};

// @desc    Delete a plan tier
// @route   DELETE /api/admin/plan-tiers/:id
// @access  Private/Admin
export const deletePlanTier = async (req, res) => {
  const { id } = req.params;
  const tier = await PlanTier.findById(id);
  if (!tier) return res.status(404).json({ message: "Plan tier not found" });

  if (tier.isSystem) {
    return res.status(400).json({ message: `System tier "${tier.name}" cannot be deleted.` });
  }

  const plansUsingTier = await Plan.countDocuments({ tier: tier.slug });
  if (plansUsingTier > 0) {
    return res.status(400).json({
      message: `Cannot delete tier "${tier.name}" because ${plansUsingTier} plan(s) use it. Delete or reassign those plans first.`,
    });
  }

  await PlanTier.findByIdAndDelete(id);

  await logAdminAction({
    adminId: req.user._id,
    action: "DELETE_PLAN_TIER",
    targetType: "PlanTier",
    details: { slug: tier.slug },
    req,
  });

  invalidateCache("plans:");
  res.status(200).json({ message: "Plan tier deleted", id });
};

// ============================================================================
// SUBSCRIPTION PLANS CRUD
// ============================================================================

// @desc    List all subscription plans (seeds defaults if none exist)
// @route   GET /api/admin/plans
// @access  Private/Admin
export const listPlans = async (req, res) => {
  await ensureDefaultTiersAndPlans();
  const [plans, tiers] = await Promise.all([
    Plan.find({}).sort({ sortOrder: 1, price: 1 }).lean(),
    PlanTier.find({}).sort({ sortOrder: 1, createdAt: 1 }).lean(),
  ]);

  res.status(200).json({ plans, tiers });
};

// @desc    Create a new subscription plan
// @route   POST /api/admin/plans
// @access  Private/Admin
export const createPlan = async (req, res) => {
  const {
    planId,
    name,
    tier,
    billingInterval = "monthly",
    durationDays,
    price,
    currency = "NPR",
    discountPercentage = 0,
    description = "",
    perks = {},
    features = [],
    active = true,
    isPopular = false,
    sortOrder = 0,
  } = req.body;

  if (!planId || !name || !tier || price === undefined) {
    return res.status(400).json({ message: "Plan ID, Name, Tier, and Price are required" });
  }

  const normalizedTier = String(tier).trim().toLowerCase();
  const tierDoc = await PlanTier.findOne({ slug: normalizedTier });
  if (!tierDoc) {
    return res.status(400).json({ message: `Plan tier "${normalizedTier}" does not exist in the Plan Tier master table.` });
  }

  const existing = await Plan.findOne({ planId: planId.trim() });
  if (existing) {
    return res.status(400).json({ message: `Plan with ID "${planId}" already exists.` });
  }

  const resolvedDuration =
    durationDays !== undefined
      ? Math.max(0, Number(durationDays) || 0)
      : normalizedTier === "free"
      ? 0
      : 30;

  const plan = await Plan.create({
    planId: planId.trim(),
    name: String(name).trim(),
    tier: normalizedTier,
    billingInterval: String(billingInterval || "monthly").trim().toLowerCase(),
    durationDays: resolvedDuration,
    price: Number(price),
    currency: String(currency || "NPR").trim().toUpperCase(),
    discountPercentage: Number(discountPercentage) || 0,
    description: String(description || "").trim(),
    perks,
    features: Array.isArray(features) ? features : [],
    active: Boolean(active),
    isPopular: Boolean(isPopular),
    isDefault: false,
    sortOrder: Number(sortOrder) || 0,
  });

  await logAdminAction({
    adminId: req.user._id,
    action: "CREATE_SUBSCRIPTION_PLAN",
    targetType: "Plan",
    details: { planId: plan.planId, tier: plan.tier, price: plan.price, currency: plan.currency },
    req,
  });

  invalidateCache("plans:");
  res.status(201).json({ message: "Subscription plan created", plan });
};

// @desc    Update subscription plan
// @route   PATCH /api/admin/plans/:id
// @access  Private/Admin
export const updatePlan = async (req, res) => {
  const { id } = req.params;
  const allowedFields = [
    "name",
    "tier",
    "billingInterval",
    "durationDays",
    "price",
    "currency",
    "discountPercentage",
    "description",
    "perks",
    "features",
    "active",
    "isPopular",
    "sortOrder",
  ];
  const updates = {};
  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }

  if (updates.tier) {
    const normalizedTier = String(updates.tier).trim().toLowerCase();
    const tierDoc = await PlanTier.findOne({ slug: normalizedTier });
    if (!tierDoc) {
      return res.status(400).json({ message: `Plan tier "${normalizedTier}" does not exist in the Plan Tier master table.` });
    }
    updates.tier = normalizedTier;
  }

  if (updates.currency) {
    updates.currency = String(updates.currency).trim().toUpperCase();
  }

  const plan = await Plan.findByIdAndUpdate(id, updates, { new: true });
  if (!plan) return res.status(404).json({ message: "Plan not found" });

  await logAdminAction({
    adminId: req.user._id,
    action: "UPDATE_SUBSCRIPTION_PLAN",
    targetType: "Plan",
    details: { planId: plan.planId, price: plan.price, active: plan.active },
    req,
  });

  invalidateCache("plans:");
  res.status(200).json({ message: "Subscription plan updated", plan });
};

// @desc    Delete subscription plan
// @route   DELETE /api/admin/plans/:id
// @access  Private/Admin
export const deletePlan = async (req, res) => {
  const { id } = req.params;

  const existing = await Plan.findById(id);
  if (!existing) return res.status(404).json({ message: "Plan not found" });

  if (existing.isDefault || existing.planId === "free") {
    return res.status(400).json({ message: "The default Free plan cannot be deleted." });
  }

  await Plan.findByIdAndDelete(id);

  await logAdminAction({
    adminId: req.user._id,
    action: "DELETE_SUBSCRIPTION_PLAN",
    targetType: "Plan",
    details: { planId: existing.planId },
    req,
  });

  invalidateCache("plans:");
  res.status(200).json({ message: "Plan deleted", id });
};

// @desc    Client-facing endpoint to fetch active plans for mobile paywall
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
