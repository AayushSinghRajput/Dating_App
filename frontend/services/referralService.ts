import { BASE_URL, fetchWithTimeout, getToken } from "./apiClient";

export interface ReferralInfo {
  referralCode: string;
  referralCount: number;
  bonusSuperLikes?: number;
  bonusPerReferral?: number;
  inviteeBonus?: number;
  bonusSuperLikesEarned?: number;
  maxReferralRewards?: number;
}

export const getReferralInfo = async (): Promise<ReferralInfo> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/referrals/me`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to load referral info");
  return data;
};
