"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  CreditCard,
  Plus,
  Trash2,
  Edit,
  CheckCircle,
  Crown,
  ToggleLeft,
  ToggleRight,
  RefreshCw,
  Star,
  Check,
  X,
  Users,
  Layers,
} from "lucide-react";
import { Header } from "@/components/Header";
import { adminApi } from "@/lib/api";

interface PlanTier {
  _id: string;
  slug: string;
  name: string;
  description: string;
  badgeText: string;
  accentColor: string;
  sortOrder: number;
  isSystem: boolean;
  active: boolean;
}

interface Plan {
  _id: string;
  planId: string;
  name: string;
  tier: string;
  billingInterval: string;
  durationDays: number;
  price: number;
  currency: string;
  discountPercentage: number;
  description?: string;
  perks: {
    likesPerDay: number;
    superLikesPerDay: number;
    superLikesPerMonth: number;
    rewindsPerMonth: number;
    boostsPerDay: number;
    seeWhoLikedYou: boolean;
    priorityMatches: boolean;
    passportMode: boolean;
    adFree: boolean;
  };
  active: boolean;
  isPopular: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}

export default function PlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [tiers, setTiers] = useState<PlanTier[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [showTierModal, setShowTierModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [editingTier, setEditingTier] = useState<PlanTier | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [notification, setNotification] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Plan form states
  const [planId, setPlanId] = useState("");
  const [name, setName] = useState("");
  const [tier, setTier] = useState("pro");
  const [billingInterval, setBillingInterval] = useState("monthly");
  const [durationDays, setDurationDays] = useState<number>(30);
  const [price, setPrice] = useState<number>(500);
  const [currency, setCurrency] = useState("NPR");
  const [discountPercentage, setDiscountPercentage] = useState<number>(0);
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState<number>(1);
  const [isPopular, setIsPopular] = useState(false);
  const [active, setActive] = useState(true);

  // Perks
  const [likesPerDay, setLikesPerDay] = useState(9999);
  const [superLikesPerDay, setSuperLikesPerDay] = useState(5);
  const [rewindsPerMonth, setRewindsPerMonth] = useState(9999);
  const [boostsPerDay, setBoostsPerDay] = useState(1);
  const [seeWhoLikedYou, setSeeWhoLikedYou] = useState(true);
  const [priorityMatches, setPriorityMatches] = useState(true);
  const [passportMode, setPassportMode] = useState(false);
  const [adFree, setAdFree] = useState(true);

  // Tier master form states
  const [tierSlug, setTierSlug] = useState("");
  const [tierName, setTierName] = useState("");
  const [tierDesc, setTierDesc] = useState("");
  const [tierBadge, setTierBadge] = useState("");
  const [tierColor, setTierColor] = useState("#d97706");
  const [tierSortOrder, setTierSortOrder] = useState(2);

  const fetchPlans = async () => {
    setLoading(true);
    try {
      const res = await adminApi.getPlans();
      setPlans(res.plans || []);
      setTiers(res.tiers || []);
    } catch (err: any) {
      console.error("Failed to load plans:", err);
      setNotification({ type: "error", text: "Failed to load subscription plans" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
  }, []);

  const openCreateModal = () => {
    const defaultTier = tiers.find((t) => t.slug !== "free")?.slug || tiers[0]?.slug || "pro";
    setEditingPlan(null);
    setPlanId(`plan_${Date.now()}`);
    setName("");
    setTier(defaultTier);
    setBillingInterval("monthly");
    setDurationDays(30);
    setPrice(500);
    setCurrency("NPR");
    setDiscountPercentage(0);
    setDescription("");
    setSortOrder(plans.length);
    setIsPopular(false);
    setActive(true);
    setLikesPerDay(9999);
    setSuperLikesPerDay(5);
    setRewindsPerMonth(9999);
    setBoostsPerDay(1);
    setSeeWhoLikedYou(true);
    setPriorityMatches(true);
    setPassportMode(false);
    setAdFree(true);
    setShowModal(true);
  };

  const openEditModal = (plan: Plan) => {
    setEditingPlan(plan);
    setPlanId(plan.planId);
    setName(plan.name);
    setTier(plan.tier);
    setBillingInterval(plan.billingInterval);
    setDurationDays(plan.durationDays ?? (plan.tier === "free" ? 0 : 30));
    setPrice(plan.price);
    setCurrency(plan.currency || "NPR");
    setDiscountPercentage(plan.discountPercentage || 0);
    setDescription(plan.description || "");
    setSortOrder(plan.sortOrder ?? 0);
    setIsPopular(plan.isPopular || false);
    setActive(plan.active);
    setLikesPerDay(plan.perks?.likesPerDay ?? 20);
    setSuperLikesPerDay(plan.perks?.superLikesPerDay ?? 1);
    setRewindsPerMonth(plan.perks?.rewindsPerMonth ?? 0);
    setBoostsPerDay(plan.perks?.boostsPerDay ?? 0);
    setSeeWhoLikedYou(plan.perks?.seeWhoLikedYou ?? false);
    setPriorityMatches(plan.perks?.priorityMatches ?? false);
    setPassportMode(plan.perks?.passportMode ?? false);
    setAdFree(plan.perks?.adFree ?? false);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);

    const payload = {
      planId,
      name,
      tier,
      billingInterval,
      durationDays: Number(durationDays) || 0,
      price: Number(price),
      currency: currency || "NPR",
      discountPercentage: Number(discountPercentage) || 0,
      description,
      sortOrder: Number(sortOrder) || 0,
      isPopular,
      active,
      perks: {
        likesPerDay: Number(likesPerDay),
        superLikesPerDay: Number(superLikesPerDay),
        superLikesPerMonth: Number(superLikesPerDay) * 30,
        rewindsPerMonth: Number(rewindsPerMonth),
        boostsPerDay: Number(boostsPerDay),
        seeWhoLikedYou,
        priorityMatches,
        passportMode,
        adFree,
      },
    };

    try {
      if (editingPlan) {
        await adminApi.updatePlan(editingPlan._id, payload);
        setNotification({ type: "success", text: "Subscription plan updated successfully." });
      } else {
        await adminApi.createPlan(payload);
        setNotification({ type: "success", text: "New subscription plan created." });
      }
      setShowModal(false);
      fetchPlans();
    } catch (err: any) {
      setNotification({ type: "error", text: err.message || "Failed to save plan." });
    } finally {
      setFormLoading(false);
    }
  };

  const handleToggleActive = async (id: string, current: boolean) => {
    try {
      await adminApi.updatePlan(id, { active: !current });
      setPlans((prev) => prev.map((p) => (p._id === id ? { ...p, active: !current } : p)));
    } catch (err: any) {
      setNotification({ type: "error", text: err.message || "Failed to toggle status." });
    }
  };

  const handleDelete = async (id: string, planName: string) => {
    if (!confirm(`Are you sure you want to delete plan "${planName}"?`)) return;

    try {
      await adminApi.deletePlan(id);
      setPlans((prev) => prev.filter((p) => p._id !== id));
      setNotification({ type: "success", text: "Plan deleted." });
    } catch (err: any) {
      setNotification({ type: "error", text: err.message || "Failed to delete plan." });
    }
  };

  // Tier Master CRUD handlers
  const openCreateTierModal = () => {
    setEditingTier(null);
    setTierSlug("");
    setTierName("");
    setTierDesc("");
    setTierBadge("");
    setTierColor("#d97706");
    setTierSortOrder(tiers.length);
    setShowTierModal(true);
  };

  const openEditTierModal = (t: PlanTier) => {
    setEditingTier(t);
    setTierSlug(t.slug);
    setTierName(t.name);
    setTierDesc(t.description || "");
    setTierBadge(t.badgeText || "");
    setTierColor(t.accentColor || "#d97706");
    setTierSortOrder(t.sortOrder ?? 0);
    setShowTierModal(true);
  };

  const handleSaveTier = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormLoading(true);
    try {
      if (editingTier) {
        await adminApi.updatePlanTier(editingTier._id, {
          name: tierName,
          description: tierDesc,
          badgeText: tierBadge,
          accentColor: tierColor,
          sortOrder: Number(tierSortOrder) || 0,
        });
        setNotification({ type: "success", text: "Plan tier updated." });
      } else {
        await adminApi.createPlanTier({
          slug: tierSlug,
          name: tierName,
          description: tierDesc,
          badgeText: tierBadge,
          accentColor: tierColor,
          sortOrder: Number(tierSortOrder) || 0,
        });
        setNotification({ type: "success", text: "New plan tier added to master table." });
      }
      setShowTierModal(false);
      fetchPlans();
    } catch (err: any) {
      setNotification({ type: "error", text: err.message || "Failed to save plan tier." });
    } finally {
      setFormLoading(false);
    }
  };

  const handleDeleteTier = async (t: PlanTier) => {
    if (!confirm(`Delete plan tier "${t.name}"?`)) return;
    try {
      await adminApi.deletePlanTier(t._id);
      setNotification({ type: "success", text: "Plan tier deleted." });
      fetchPlans();
    } catch (err: any) {
      setNotification({ type: "error", text: err.message || "Failed to delete plan tier." });
    }
  };

  const activePlansCount = plans.filter((p) => p.active).length;
  const popularPlan = plans.find((p) => p.isPopular);

  return (
    <div className="flex-1 flex flex-col bg-slate-950 text-slate-100 min-h-screen">
      <Header
        title="Subscription Plan Editor & Master Tiers"
        description="Manage the Plan Tier master table and configure NPR pricing, 30-day billing durations, and feature entitlements."
      />

      <main className="p-4 sm:p-6 lg:p-8 space-y-6 sm:space-y-8 flex-1 max-w-7xl w-full mx-auto">
        {/* Toast */}
        {notification && (
          <div
            className={`p-4 rounded-xl border text-xs flex items-center justify-between ${
              notification.type === "success"
                ? "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
                : "bg-rose-950/40 border-rose-800/60 text-rose-300"
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{notification.text}</span>
            </div>
            <button
              onClick={() => setNotification(null)}
              className="text-slate-400 hover:text-white ml-4 font-bold"
            >
              ✕
            </button>
          </div>
        )}

        {/* Top Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Total Configured Plans
              </span>
              <CreditCard className="w-5 h-5 text-indigo-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-white mt-2">
              {plans.length}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">{tiers.length} tier(s) in master table</p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                Live on Mobile Paywall
              </span>
              <CheckCircle className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-400 mt-2">
              {activePlansCount}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Reflected immediately in app</p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-400 uppercase tracking-wider">
                Flagship Featured Tier
              </span>
              <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
            </div>
            <div className="text-lg sm:text-xl font-extrabold text-white mt-2 truncate">
              {popularPlan ? popularPlan.name : "None designated"}
            </div>
            <p className="text-[11px] text-slate-500 mt-1">Highlighted with Pro ribbon in-app</p>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-purple-400 uppercase tracking-wider">
                Subscriber Roster
              </span>
              <Users className="w-5 h-5 text-purple-400" />
            </div>
            <Link
              href="/subscriptions"
              className="text-xs font-semibold text-rose-400 hover:text-rose-300 flex items-center gap-1.5 mt-3"
            >
              <span>Manage active user accounts →</span>
            </Link>
          </div>
        </div>

        {/* Plan Tiers Master Table */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-400" />
                <span>Plan Tiers Master Table</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Add or edit plan tiers here instead of hardcoded enums. Plans link to these tiers.
              </p>
            </div>
            <button
              onClick={openCreateTierModal}
              className="py-1.5 px-3 rounded-xl font-semibold text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Tier</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-3">
            {tiers.map((t) => (
              <div
                key={t._id}
                className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: t.accentColor || "#e63946" }}
                />
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <span>{t.name}</span>
                    <span className="text-[10px] font-mono text-slate-500">({t.slug})</span>
                    {t.isSystem && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 uppercase">
                        System
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 ml-2">
                  <button
                    onClick={() => openEditTierModal(t)}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white"
                    title="Edit Tier"
                  >
                    <Edit className="w-3 h-3" />
                  </button>
                  {!t.isSystem && (
                    <button
                      onClick={() => handleDeleteTier(t)}
                      className="p-1 rounded-lg hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                      title="Delete Tier"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Action Header */}
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-rose-500" />
            <span>Paywall Subscription Plans</span>
          </h2>

          <div className="flex items-center gap-3">
            <button
              onClick={fetchPlans}
              disabled={loading}
              className="p-2 rounded-xl bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-300 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={openCreateModal}
              className="py-2 px-4 rounded-xl font-semibold text-xs bg-gradient-to-r from-rose-600 to-pink-500 hover:from-rose-500 hover:to-pink-400 text-white shadow-lg shadow-rose-600/20 flex items-center gap-2 transition-all"
            >
              <Plus className="w-4 h-4" />
              <span>Create New Plan</span>
            </button>
          </div>
        </div>

        {/* Plans Grid */}
        {loading ? (
          <div className="text-center py-20 text-slate-500 text-sm">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-rose-500" />
            Loading subscription plans...
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {plans.map((plan) => (
              <div
                key={plan._id}
                className={`bg-slate-900/90 border rounded-2xl p-6 relative flex flex-col justify-between transition-all ${
                  plan.isPopular
                    ? "border-amber-500/50 shadow-xl shadow-amber-950/20 ring-1 ring-amber-500/20"
                    : plan.active
                    ? "border-slate-800"
                    : "border-slate-800/40 opacity-60"
                }`}
              >
                {plan.isPopular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 text-[10px] font-black uppercase tracking-wider shadow-md flex items-center gap-1">
                    <Star className="w-3 h-3 fill-slate-950" />
                    <span>Most Popular Choice</span>
                  </div>
                )}

                <div>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-base font-bold text-white">{plan.name}</h3>
                      <span className="text-[11px] font-mono text-slate-500">{plan.planId}</span>
                    </div>

                    <span className="px-2 py-0.5 rounded-md font-mono text-[10px] font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/30">
                      {plan.tier}
                    </span>
                  </div>

                  {/* Price Block */}
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-3xl font-black text-white font-mono">
                      {plan.currency === "NPR" ? "Rs." : plan.currency} {plan.price}
                    </span>
                    <span className="text-xs text-slate-400 uppercase font-semibold">
                      {plan.durationDays > 0 ? `/ ${plan.durationDays} days` : "/ forever"}
                    </span>
                    {plan.discountPercentage > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                        Save {plan.discountPercentage}%
                      </span>
                    )}
                  </div>

                  {plan.description && (
                    <p className="text-xs text-slate-400 mt-2">{plan.description}</p>
                  )}

                  {/* Perks List */}
                  <div className="mt-5 space-y-2.5 border-t border-slate-800/80 pt-4 text-xs text-slate-300">
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{plan.perks?.likesPerDay >= 9999 ? "Unlimited Likes" : `${plan.perks?.likesPerDay} Likes / Day`}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{plan.perks?.superLikesPerDay ?? 1} Super Likes / Day</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {plan.perks?.seeWhoLikedYou ? (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <X className="w-4 h-4 text-slate-600 shrink-0" />
                      )}
                      <span className={plan.perks?.seeWhoLikedYou ? "" : "text-slate-500"}>
                        See Who Liked You
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(plan.perks?.boostsPerDay ?? 0) > 0 ? (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <X className="w-4 h-4 text-slate-600 shrink-0" />
                      )}
                      <span className={(plan.perks?.boostsPerDay ?? 0) > 0 ? "" : "text-slate-500"}>
                        {plan.perks?.boostsPerDay || 0} Daily Profile Boost
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {(plan.perks?.rewindsPerMonth ?? 0) > 0 ? (
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <X className="w-4 h-4 text-slate-600 shrink-0" />
                      )}
                      <span className={(plan.perks?.rewindsPerMonth ?? 0) > 0 ? "" : "text-slate-500"}>
                        {(plan.perks?.rewindsPerMonth ?? 0) >= 9999 ? "Unlimited Rewinds" : `${plan.perks?.rewindsPerMonth ?? 0} Rewinds`}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Card Footer Actions */}
                <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between">
                  <button
                    onClick={() => handleToggleActive(plan._id, plan.active)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      plan.active
                        ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                        : "bg-slate-800 border-slate-700 text-slate-400"
                    }`}
                  >
                    {plan.active ? (
                      <>
                        <ToggleRight className="w-4 h-4 text-emerald-400" />
                        <span>Active</span>
                      </>
                    ) : (
                      <>
                        <ToggleLeft className="w-4 h-4 text-slate-500" />
                        <span>Inactive</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openEditModal(plan)}
                      className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                      title="Edit Plan & Pricing"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>
                    {!plan.isDefault && plan.planId !== "free" && (
                      <button
                        onClick={() => handleDelete(plan._id, plan.name)}
                        className="p-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition-colors"
                        title="Delete Plan"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Create / Edit Plan Modal */}
        {showModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
              <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Crown className="w-4 h-4 text-amber-400" />
                  <span>{editingPlan ? "Edit Subscription Plan" : "Create Subscription Plan"}</span>
                </div>
                <button
                  onClick={() => setShowModal(false)}
                  className="text-slate-400 hover:text-white font-bold"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto flex-1">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Plan ID (Identifier)
                    </label>
                    <input
                      type="text"
                      value={planId}
                      onChange={(e) => setPlanId(e.target.value)}
                      placeholder="e.g. pro_monthly"
                      required
                      disabled={!!editingPlan}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Display Title
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Soulmate Pro"
                      required
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                    Short Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. 30 days of unlimited likes, boosts, and full visibility."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Tier (Master Table)
                    </label>
                    <select
                      value={tier}
                      onChange={(e) => setTier(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                    >
                      {tiers.map((t) => (
                        <option key={t._id} value={t.slug}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Duration (Days)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={durationDays}
                      onChange={(e) => setDurationDays(parseInt(e.target.value, 10) || 0)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Price ({currency})
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={price}
                      onChange={(e) => setPrice(parseFloat(e.target.value) || 0)}
                      required
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Billing Label
                    </label>
                    <input
                      type="text"
                      value={billingInterval}
                      onChange={(e) => setBillingInterval(e.target.value)}
                      placeholder="monthly / forever"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Discount % Badge
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={discountPercentage}
                      onChange={(e) => setDiscountPercentage(parseInt(e.target.value, 10) || 0)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none focus:border-rose-500 font-mono"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-6">
                    <input
                      type="checkbox"
                      id="popularCheck"
                      checked={isPopular}
                      onChange={(e) => setIsPopular(e.target.checked)}
                      className="rounded accent-amber-500"
                    />
                    <label htmlFor="popularCheck" className="text-xs text-amber-300 font-bold cursor-pointer">
                      Mark Popular
                    </label>
                  </div>
                </div>

                {/* Perks Configuration */}
                <div className="pt-2">
                  <div className="text-[11px] font-semibold text-slate-400 mb-2 uppercase tracking-wider">
                    Feature Entitlements
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1 uppercase font-semibold">
                          Likes / Day (9999 = Unlimited)
                        </label>
                        <input
                          type="number"
                          value={likesPerDay}
                          onChange={(e) => setLikesPerDay(parseInt(e.target.value, 10) || 0)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1 uppercase font-semibold">
                          SuperLikes / Day
                        </label>
                        <input
                          type="number"
                          value={superLikesPerDay}
                          onChange={(e) => setSuperLikesPerDay(parseInt(e.target.value, 10) || 0)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1 uppercase font-semibold">
                          Rewinds / Month (9999 = Unlimited)
                        </label>
                        <input
                          type="number"
                          value={rewindsPerMonth}
                          onChange={(e) => setRewindsPerMonth(parseInt(e.target.value, 10) || 0)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1 uppercase font-semibold">
                          Boosts / Day
                        </label>
                        <input
                          type="number"
                          value={boostsPerDay}
                          onChange={(e) => setBoostsPerDay(parseInt(e.target.value, 10) || 0)}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={seeWhoLikedYou}
                          onChange={(e) => setSeeWhoLikedYou(e.target.checked)}
                          className="rounded accent-rose-500"
                        />
                        <span>See Likes</span>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={priorityMatches}
                          onChange={(e) => setPriorityMatches(e.target.checked)}
                          className="rounded accent-rose-500"
                        />
                        <span>Priority</span>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={passportMode}
                          onChange={(e) => setPassportMode(e.target.checked)}
                          className="rounded accent-rose-500"
                        />
                        <span>Passport</span>
                      </label>

                      <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={adFree}
                          onChange={(e) => setAdFree(e.target.checked)}
                          className="rounded accent-rose-500"
                        />
                        <span>Ad-Free</span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="pt-4 flex items-center justify-end gap-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={formLoading}
                    className="px-5 py-2 rounded-xl font-semibold text-xs bg-gradient-to-r from-rose-600 to-pink-500 hover:from-rose-500 hover:to-pink-400 text-white shadow-lg shadow-rose-600/20"
                  >
                    {formLoading ? "Saving..." : editingPlan ? "Update Plan" : "Create Plan"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Create / Edit Plan Tier Modal */}
        {showTierModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
              <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span>{editingTier ? "Edit Plan Tier" : "Add Plan Tier"}</span>
                </div>
                <button
                  onClick={() => setShowTierModal(false)}
                  className="text-slate-400 hover:text-white font-bold"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveTier} className="p-6 space-y-4">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                    Tier Slug
                  </label>
                  <input
                    type="text"
                    value={tierSlug}
                    onChange={(e) => setTierSlug(e.target.value)}
                    placeholder="e.g. vip"
                    required
                    disabled={!!editingTier}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white font-mono disabled:opacity-60"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                    Tier Name
                  </label>
                  <input
                    type="text"
                    value={tierName}
                    onChange={(e) => setTierName(e.target.value)}
                    placeholder="e.g. VIP"
                    required
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Accent Color
                    </label>
                    <input
                      type="color"
                      value={tierColor}
                      onChange={(e) => setTierColor(e.target.value)}
                      className="w-full h-9 bg-slate-950 border border-slate-800 rounded-xl px-1 py-1 cursor-pointer"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1 uppercase tracking-wider">
                      Sort Order
                    </label>
                    <input
                      type="number"
                      value={tierSortOrder}
                      onChange={(e) => setTierSortOrder(parseInt(e.target.value, 10) || 0)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2 text-xs text-white font-mono"
                    />
                  </div>
                </div>

                <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowTierModal(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={formLoading}
                    className="px-5 py-2 rounded-xl font-semibold text-xs bg-amber-500 hover:bg-amber-400 text-slate-950"
                  >
                    {formLoading ? "Saving..." : editingTier ? "Update Tier" : "Add Tier"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
