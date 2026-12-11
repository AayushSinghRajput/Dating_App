import AsyncStorage from "@react-native-async-storage/async-storage";
import { BASE_URL } from "./apiClient";

export interface PremiumStatus {
  isPremium: boolean;
  premiumExpiresAt: string | null;
  likesUsedToday: number;
  likesRemaining: number | null;
  superLikesUsedToday: number;
  superLikesRemaining: number;
  boostedUntil: string | null;
  boostActive: boolean;
}

export interface FonepayBank {
  id: string;
  name: string;
  intentScheme: string;
  packageName?: string;
  icon: string | null;
}

export interface FonepayBanksResponse {
  enabled: boolean;
  banks: FonepayBank[];
}

export interface FonepaySession {
  transactionUuid: string;
  amount: number;
  currency: string;
  expiresAt: string;
  qrMessage: string;
  qrString: string;
  websocketUrl: string | null;
  qrDisplayName: string;
}

export interface FonepayVerifyResponse {
  status: "pending" | "completed" | "failed" | "expired" | "cancelled";
  settledNow: boolean;
  isPremium: boolean;
  premiumExpiresAt: string | null;
}

export const getFonepayBanks = async (): Promise<FonepayBanksResponse> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/payments/fonepay/banks`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to load Fonepay banks");
  return data;
};

export const initiateFonepayPayment = async (): Promise<FonepaySession> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(`${BASE_URL}/api/payments/fonepay/initiate`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ plan: "premium_monthly" }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to start Fonepay payment");
  return data;
};

export const verifyFonepayPayment = async (
  transactionUuid: string
): Promise<FonepayVerifyResponse> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(
    `${BASE_URL}/api/payments/fonepay/verify/${encodeURIComponent(transactionUuid)}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to verify Fonepay payment");
  return data;
};

export const cancelFonepayPayment = async (
  transactionUuid: string,
  reason: "user" | "back" | "closed" = "user"
): Promise<FonepayVerifyResponse> => {
  const token = await AsyncStorage.getItem("token");
  if (!token) throw new Error("User not authenticated");
  const res = await fetch(
    `${BASE_URL}/api/payments/fonepay/cancel/${encodeURIComponent(transactionUuid)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ reason }),
    }
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to cancel Fonepay payment");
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
