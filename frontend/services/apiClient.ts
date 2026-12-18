import AsyncStorage from "@react-native-async-storage/async-storage";
import Toast from "react-native-toast-message";
import * as Application from "expo-application";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { clearAllCache } from "./cache";

// Shared HTTP/auth infrastructure used by every feature service. Not a
// feature itself — keep this file to plumbing only (base URL, token
// lifecycle, default headers) so each service stays focused on its own
// domain's endpoints.

export const PRODUCTION_API_URL = "https://soulmate-server-kx0e.onrender.com";

// When running locally in development (__DEV__ is true):
// - Uses EXPO_PUBLIC_API_URL from .env if defined, otherwise falls back to PRODUCTION_API_URL.
// When built into a standalone release APK (__DEV__ is false):
// - Automatically routes to Render production backend (PRODUCTION_API_URL)
//   unless EXPO_PUBLIC_API_URL explicitly provides an https URL.
export const BASE_URL = __DEV__
  ? (process.env.EXPO_PUBLIC_API_URL || PRODUCTION_API_URL)
  : (process.env.EXPO_PUBLIC_API_URL && process.env.EXPO_PUBLIC_API_URL.startsWith("https://")
      ? process.env.EXPO_PUBLIC_API_URL
      : PRODUCTION_API_URL);

let cachedDeviceId: string | null = null;

/**
 * Returns a stable, persistent device identifier.
 * Uses Android ID on Android or a stored UUID on iOS/web.
 */
export const getDeviceId = async (): Promise<string> => {
  if (cachedDeviceId) return cachedDeviceId;
  try {
    let id = await AsyncStorage.getItem("@soulmate_device_id");
    if (!id) {
      if (Platform.OS === "android") {
        id = Application.getAndroidId() || Crypto.randomUUID();
      } else if (Platform.OS === "ios") {
        id = (await Application.getIosIdForVendorAsync()) || Crypto.randomUUID();
      } else {
        id = Crypto.randomUUID();
      }
      if (id) {
        await AsyncStorage.setItem("@soulmate_device_id", id);
      }
    }
    cachedDeviceId = id || "unknown-device";
    return cachedDeviceId;
  } catch {
    return "unknown-device";
  }
};

let isHandlingAuthFailure = false;
let isHandlingMaintenance = false;

/**
 * Handles 401 (Unauthorized), 403 (account banned/frozen), and 503 (Maintenance).
 * Only clears the stored session on 401 or explicit account/device suspension
 * (banned/frozen); quota-limit and permission 403s are left for the calling
 * screen to handle without logging the user out.
 */
export const handleAuthFailure = async (response: Response): Promise<boolean> => {
  if (response.status === 503) {
    if (!isHandlingMaintenance) {
      isHandlingMaintenance = true;
      try {
        let message = "We are currently undergoing scheduled maintenance. Please check back shortly.";
        try {
          const clone = response.clone();
          const data = await clone.json();
          if (data?.message) message = data.message;
        } catch {}

        Toast.show({
          type: "error",
          text1: "Maintenance Mode",
          text2: message,
          visibilityTime: 5000,
        });
      } finally {
        setTimeout(() => {
          isHandlingMaintenance = false;
        }, 5000);
      }
    }
    return true;
  }

  if (response.status === 401 || response.status === 403) {
    let data: any = null;
    try {
      const clone = response.clone();
      data = await clone.json();
    } catch {}

    // Leave quota limits and resource permission 403s to the caller instead of
    // terminating the user's session.
    if (response.status === 403 && !data?.banned && !data?.frozen) {
      return false;
    }

    const currentToken = await getToken();
    if (currentToken && !isHandlingAuthFailure) {
      isHandlingAuthFailure = true;
      try {
        const message =
          data?.message || "Your session has expired. Please log in again.";

        Toast.show({
          type: "error",
          text1: response.status === 403 ? "Account Restricted" : "Session Expired",
          text2: message,
          visibilityTime: 4000,
        });

        await clearToken();
      } finally {
        setTimeout(() => {
          isHandlingAuthFailure = false;
        }, 3000);
      }
      return true;
    }
  }
  return false;
};

export const fetchWithTimeout = async (
  url: string,
  options: RequestInit = {},
  timeoutMs: number = 30000
): Promise<Response> => {
  const isAuthEndpoint =
    url.includes("/api/auth/login") ||
    url.includes("/api/auth/register") ||
    url.includes("/api/auth/google") ||
    url.includes("/api/auth/refresh") ||
    url.includes("/api/auth/logout");
  // Allow extra time on auth requests so cold starts on Render free tier don't abort login
  const effectiveTimeoutMs = isAuthEndpoint ? Math.max(timeoutMs, 60000) : timeoutMs;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), effectiveTimeoutMs);
  try {
    const deviceId = await getDeviceId().catch(() => "");
    const headers = new Headers(options.headers || {});
    if (deviceId && !headers.has("x-device-id")) {
      headers.set("x-device-id", deviceId);
    }

    const res1 = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
    let res = res1;

    if (res.status === 401 && !isAuthEndpoint) {
      const freshToken = await refreshAccessToken();
      if (freshToken) {
        const retryHeaders = new Headers(headers);
        retryHeaders.set("Authorization", `Bearer ${freshToken}`);
        res = await fetch(url, {
          ...options,
          headers: retryHeaders,
          signal: controller.signal,
        });
      }
    }

    if (!isAuthEndpoint) {
      await handleAuthFailure(res);
    }
    return res;
  } catch (error: any) {
    if (error.name === "AbortError") {
      throw new Error(`Connection timed out (${effectiveTimeoutMs / 1000}s). Server at ${BASE_URL} is unreachable.`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
};

// Token kept in memory for synchronous access (e.g. building auth headers
// without an extra await); AsyncStorage remains the source of truth across
// app restarts.
export let token: string | null = null;
export let refreshToken: string | null = null;

// Module-level pub-sub (same pattern as Toast/GlobalActionSheet) so the root
// layout's isLoggedIn state stays in sync with the token instead of only
// being checked once on cold start — login/logout/expiry all flow through
// saveToken/clearToken, so subscribing here catches every case.
type AuthListener = (loggedIn: boolean) => void;
let authListener: AuthListener | null = null;
export const onAuthChange = (listener: AuthListener | null) => {
  authListener = listener;
};

type BeforeLogoutListener = () => Promise<void>;
let beforeLogoutListener: BeforeLogoutListener | null = null;
export const onBeforeLogout = (listener: BeforeLogoutListener | null) => {
  beforeLogoutListener = listener;
};

const SECURE_TOKEN_KEY = "soulmate_auth_token";
const SECURE_REFRESH_TOKEN_KEY = "soulmate_refresh_token";
const LEGACY_TOKEN_KEY = "token";
const LEGACY_REFRESH_TOKEN_KEY = "refreshToken";

async function readStoredValue(secureKey: string, legacyKey: string): Promise<string | null> {
  if (Platform.OS === "web") {
    return AsyncStorage.getItem(legacyKey);
  }
  const secure = await SecureStore.getItemAsync(secureKey);
  if (secure) return secure;

  // One-time migration from legacy AsyncStorage so existing sessions stay logged in.
  const legacy = await AsyncStorage.getItem(legacyKey);
  if (legacy) {
    await SecureStore.setItemAsync(secureKey, legacy).catch(() => {});
    await AsyncStorage.removeItem(legacyKey).catch(() => {});
    return legacy;
  }
  return null;
}

export const getToken = async (): Promise<string | null> => {
  if (token) return token;
  const storedToken = await readStoredValue(SECURE_TOKEN_KEY, LEGACY_TOKEN_KEY);
  if (storedToken) token = storedToken;
  return storedToken;
};

export const getRefreshToken = async (): Promise<string | null> => {
  if (refreshToken) return refreshToken;
  const storedRefresh = await readStoredValue(
    SECURE_REFRESH_TOKEN_KEY,
    LEGACY_REFRESH_TOKEN_KEY
  );
  if (storedRefresh) refreshToken = storedRefresh;
  return storedRefresh;
};

export const initToken = async (): Promise<void> => {
  await Promise.all([getToken(), getRefreshToken()]);
};

export const saveToken = async (
  newToken: string,
  newRefreshToken?: string
): Promise<void> => {
  const wasLoggedIn = Boolean(token);
  token = newToken;
  if (newRefreshToken !== undefined) {
    refreshToken = newRefreshToken;
  }
  if (Platform.OS === "web") {
    await AsyncStorage.setItem(LEGACY_TOKEN_KEY, newToken);
    if (newRefreshToken !== undefined) {
      await AsyncStorage.setItem(LEGACY_REFRESH_TOKEN_KEY, newRefreshToken);
    }
  } else {
    await SecureStore.setItemAsync(SECURE_TOKEN_KEY, newToken);
    await AsyncStorage.removeItem(LEGACY_TOKEN_KEY).catch(() => {});
    if (newRefreshToken !== undefined) {
      await SecureStore.setItemAsync(SECURE_REFRESH_TOKEN_KEY, newRefreshToken);
      await AsyncStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY).catch(() => {});
    }
  }
  if (!wasLoggedIn) {
    authListener?.(true);
  }
};

export const clearToken = async (): Promise<void> => {
  try {
    await beforeLogoutListener?.();
  } catch {
    // Never block logout cleanup if pre-logout hook fails
  }
  const rt = await getRefreshToken().catch(() => null);
  if (rt) {
    fetch(`${BASE_URL}/api/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    }).catch(() => {});
  }
  token = null;
  refreshToken = null;
  clearAllCache();
  if (Platform.OS !== "web") {
    await SecureStore.deleteItemAsync(SECURE_TOKEN_KEY).catch(() => {});
    await SecureStore.deleteItemAsync(SECURE_REFRESH_TOKEN_KEY).catch(() => {});
  }
  await AsyncStorage.removeItem(LEGACY_TOKEN_KEY).catch(() => {});
  await AsyncStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY).catch(() => {});
  authListener?.(false);
};

let refreshPromise: Promise<string | null> | null = null;

export const refreshAccessToken = async (): Promise<string | null> => {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const rt = await getRefreshToken();
      if (!rt) return null;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30000);
      let res: Response;
      try {
        res = await fetch(`${BASE_URL}/api/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken: rt }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeoutId);
      }
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data?.token) return null;

      await saveToken(data.token, data.refreshToken);
      return data.token as string;
    } catch {
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
};

export const getCurrentUserId = async (): Promise<string | null> => {
  const t = await getToken();
  if (!t) return null;
  try {
    const payload = JSON.parse(atob(t.split(".")[1]));
    if (payload.exp && payload.exp * 1000 < Date.now()) {
      return null;
    }
    return payload.id ?? null;
  } catch {
    return null;
  }
};

export const getHeaders = (withAuth: boolean = false): Record<string, string> => {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (withAuth && token) headers.Authorization = `Bearer ${token}`;
  return headers;
};

/**
 * Safely parses a Fetch Response as JSON, throwing a descriptive error if the
 * server returns non-JSON content (e.g. a Render "Not Found" or 502 HTML page).
 */
export const parseJsonResponse = async <T = any>(res: Response): Promise<T> => {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    const preview = text.trim().slice(0, 120);
    throw new Error(
      `Unexpected server response (HTTP ${res.status})${preview ? `: ${preview}` : ""}`
    );
  }
};

// --- Client Configuration & Announcements ---

export interface ClientLimits {
  boostDurationMinutes: number;
  defaultDiscoveryRadiusKm: number;
  maxDiscoveryRadiusKm: number;
}

export interface ClientConfigResponse {
  limits: ClientLimits;
  maintenance: {
    active: boolean;
    notice: string;
  };
}

export const fetchClientConfig = async (): Promise<ClientConfigResponse | null> => {
  try {
    const res = await fetchWithTimeout(`${BASE_URL}/api/config/client`, {
      method: "GET",
      headers: getHeaders(false),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
};

export interface AnnouncementItem {
  _id: string;
  title: string;
  message: string;
  type: "info" | "warning" | "promo" | "critical";
  ctaText?: string;
  ctaLink?: string;
}

export const fetchActiveAnnouncements = async (): Promise<AnnouncementItem[]> => {
  try {
    const res = await fetchWithTimeout(`${BASE_URL}/api/announcements/active`, {
      method: "GET",
      headers: getHeaders(false),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.announcements || [];
  } catch {
    return [];
  }
};
