import AsyncStorage from "@react-native-async-storage/async-storage";
import { BASE_URL } from "./apiClient";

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

export const getActivePlans = async (): Promise<{ plans: SubscriptionPlan[]; tiers: PlanTier[] }> => {
  const res = await fetch(`${BASE_URL}/api/plans/active`);
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to load subscription plans");
  return { plans: data.plans || [], tiers: data.tiers || [] };
};

export const initiateEsewaPayment = async (planId = "pro_monthly"): Promise<{ formUrl: string }> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/payments/esewa/initiate`, {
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
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/payments/khalti/initiate`, {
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

export const getPremiumStatus = async (): Promise<PremiumStatus> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/premium/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to load premium status");
  return data;
};

export const activateBoost = async (): Promise<{ boostedUntil: string }> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/premium/boost`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to activate boost");
  return data;
};
