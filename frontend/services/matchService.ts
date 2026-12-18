import { BASE_URL, handleAuthFailure, getToken, fetchWithTimeout } from "./apiClient";
import { getOrFetch, invalidateCache } from "./cache";
import { invalidatePremiumStatusCache } from "./paymentService";
import { ProfilePrompt } from "@/src/constants/prompts";

const MATCHES_CACHE_KEY = "match:matches";
const MATCHES_TTL_MS = 60 * 1000;

export interface IntroPayload {
  introMessage?: string;
  prompt?: {
    question: string;
    answer: string;
  };
}

export const invalidateMatchesCache = (): void => {
  invalidateCache(MATCHES_CACHE_KEY);
};

export const likeProfile = async (
  targetProfileId: string,
  options?: IntroPayload
) => {
  try {
    const token = await getToken();
    if (!token) throw new Error("User not authenticated");
    const response = await fetchWithTimeout(`${BASE_URL}/api/match/like`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        targetProfileId,
        ...(options?.introMessage ? { introMessage: options.introMessage } : {}),
        ...(options?.prompt ? { prompt: options.prompt } : {}),
      }),
    });
    if (!response.ok) {
      await handleAuthFailure(response);
      const data = await response.json().catch(() => ({}));
      throw new Error(data.message || "Failed to like profile");
    }
    const data = await response.json();
    invalidatePremiumStatusCache();
    if (data?.matched || data?.isMatch || data?.match) {
      invalidateCache(MATCHES_CACHE_KEY);
    }
    return data;
  } catch (error: any) {
    console.error("Error liking profile:", error.message);
    throw new Error(error.message || "Failed to like profile");
  }
};

export const superLikeProfile = async (
  targetProfileId: string,
  options?: IntroPayload
) => {
  try {
    const token = await getToken();
    if (!token) throw new Error("User not authenticated");
    const response = await fetchWithTimeout(`${BASE_URL}/api/match/super-like`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        targetProfileId,
        ...(options?.introMessage ? { introMessage: options.introMessage } : {}),
        ...(options?.prompt ? { prompt: options.prompt } : {}),
      }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message || "Failed to send super like");
    invalidatePremiumStatusCache();
    if (data?.matched || data?.isMatch || data?.match) {
      invalidateCache(MATCHES_CACHE_KEY);
    }
    return data;
  } catch (error: any) {
    console.error("Error super-liking profile:", error.message);
    throw new Error(error.message || "Failed to send super like");
  }
};

export const rewindLastSwipe = async (): Promise<{ targetProfileId: string }> => {
  const token = await getToken();
  if (!token) throw new Error("User not authenticated");
  const response = await fetchWithTimeout(`${BASE_URL}/api/match/rewind`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Failed to rewind");
  return data;
};

export const passProfile = async (targetProfileId: string) => {
  try {
    const token = await getToken();
    if (!token) throw new Error("User not authenticated");
    const response = await fetchWithTimeout(`${BASE_URL}/api/match/pass`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ targetProfileId }),
    });
    const data = await response.json();
    return data;
  } catch (error: any) {
    console.error(
      "Error passing profile:",
      error.response?.data || error.message
    );
    throw new Error(error.response?.data?.message || "Failed to pass profile");
  }
};

export interface MatchProfile {
  id: string;
  userId: string;
  name: string;
  age?: number;
  profileImage?: string;
  photos?: string[];
  location?: string;
  aboutMe?: string;
  profession?: string;
}

/**
 * Get all matches for the logged-in user
 */
export const getMatches = async (forceRefresh = false): Promise<MatchProfile[]> => {
  return getOrFetch(
    MATCHES_CACHE_KEY,
    async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("User not authenticated");
        const response = await fetchWithTimeout(`${BASE_URL}/api/match/matches`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!response.ok) {
          await handleAuthFailure(response);
          const data = await response.json().catch(() => ({}));
          throw new Error(data.message || "Failed to get matches");
        }
        const data = await response.json();
        return data.matches || [];
      } catch (error: any) {
        console.error(
          "Error fetching matches:",
          error.message
        );
        throw new Error(error.message || "Failed to get matches");
      }
    },
    { ttlMs: MATCHES_TTL_MS, forceRefresh }
  );
};

export interface LikedByProfile {
  id: string;
  userId: string;
  name: string;
  age?: number;
  profileImage?: string;
  photos?: string[];
  location?: string;
  aboutMe?: string;
  profession?: string;
  prompts?: ProfilePrompt[];
  hobbies?: string[];
  education?: string;
  relationshipGoals?: string;
  isVerified?: boolean;
  isSuperLike?: boolean;
  introMessage?: string;
  promptQuestion?: string;
  promptAnswer?: string;
}

export const getLikedByMe = async (): Promise<LikedByProfile[]> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/match/liked-by`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || "Failed to fetch who liked you");
  }
  return data.profiles || [];
};

export const unmatchUser = async (targetUserId: string): Promise<void> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/match/unmatch`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ targetUserId }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || "Failed to unmatch");
  invalidateCache(MATCHES_CACHE_KEY);
};
