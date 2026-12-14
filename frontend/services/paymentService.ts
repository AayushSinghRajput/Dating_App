import { BASE_URL, fetchWithTimeout, getToken } from "./apiClient";
import { getOrFetch, invalidateCache } from "./cache";

const ACTIVE_PLANS_CACHE_KEY = "plans:active";
const ACTIVE_PLANS_TTL_MS = 30 * 60 * 1000;
const PREMIUM_STATUS_CACHE_KEY = "premium:status";
const PREMIUM_STATUS_TTL_MS = 60 * 1000;

export const invalidatePremiumStatusCache = (): void => {
  invalidateCache(PREMIUM_STATUS_CACHE_KEY);
};

export interface PlanPerks {
  likesPerDay: number;
  superLikesPerDay: number;
  superLikesPerMonth?: number;
  rewindsPerMonth: number;
  boostsPerDay: number;
  seeWhoLikedYou: boolean;
  priorityMatches: boolean;
  passportMode: boolean;
  adFree: boolean;
}

export interface PlanFeatureItem {
  title: string;
  description?: string;
  includedInFree?: boolean;
}

export interface SubscriptionPlan {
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
  perks: PlanPerks;
  features?: PlanFeatureItem[];
  active: boolean;
  isPopular: boolean;
  isDefault?: boolean;
  sortOrder?: number;
}

export interface PlanTier {
  _id: string;
  slug: string;
  name: string;
  description?: string;
  badgeText?: string;
  accentColor?: string;
  sortOrder?: number;
}

export interface PremiumStatus {
  isPremium: boolean;
  currentPlan: string;
  premiumStartedAt?: string | null;
  premiumExpiresAt: string | null;
  daysRemaining: number;
  perks?: PlanPerks;
  likesUsedToday: number;
  likesRemaining: number | null;
  superLikesUsedToday: number;
  superLikesRemaining: number;
  boostedUntil: string | null;
  boostActive: boolean;
}

export const getActivePlans = async (
  forceRefresh = false
): Promise<{ plans: SubscriptionPlan[]; tiers: PlanTier[] }> => {
  return getOrFetch(
    ACTIVE_PLANS_CACHE_KEY,
    async () => {
      const res = await fetchWithTimeout(`${BASE_URL}/api/plans/active`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load subscription plans");
      return { plans: data.plans || [], tiers: data.tiers || [] };
    },
    { ttlMs: ACTIVE_PLANS_TTL_MS, forceRefresh }
  );
};

export const initiateEsewaPayment = async (planId = "pro_monthly"): Promise<{ formUrl: string }> => {
  const token = await getToken();
  if (!token) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/payments/esewa/initiate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to start eSewa payment");
  return data;
};

export const initiateKhaltiPayment = async (planId = "pro_monthly"): Promise<{ paymentUrl: string }> => {
  const token = await getToken();
  if (!token) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/payments/khalti/initiate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ planId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to start Khalti payment");
  return data;
};

export const getPremiumStatus = async (forceRefresh = false): Promise<PremiumStatus> => {
  return getOrFetch(
    PREMIUM_STATUS_CACHE_KEY,
    async () => {
      const token = await getToken();
      if (!token) throw new Error("User not authenticated");
      const res = await fetchWithTimeout(`${BASE_URL}/api/premium/status`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Failed to load premium status");
      return data;
    },
    { ttlMs: PREMIUM_STATUS_TTL_MS, forceRefresh }
  );
};

export const activateBoost = async (): Promise<{ boostedUntil: string }> => {
  const token = await getToken();
  if (!token) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/premium/boost`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to activate boost");
  invalidateCache(PREMIUM_STATUS_CACHE_KEY);
  return data;
};
