import { BASE_URL, fetchWithTimeout, getHeaders, parseJsonResponse, saveToken, clearToken, getToken } from "./apiClient";

// Render's free tier can take ~30-60s to wake if a ping window was missed.
const AUTH_TIMEOUT_MS = 60000;

export interface UserProfile {
  _id: string;
  username: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthResponse {
  token?: string;
  refreshToken?: string;
  message?: string;
  user?: UserProfile;
}

// 🔹 Login
export const login = async (
  email: string,
  password: string
): Promise<AuthResponse> => {
  try {
    const res = await fetchWithTimeout(`${BASE_URL}/api/auth/login`, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({ email, password }),
    }, AUTH_TIMEOUT_MS);

    const data = await parseJsonResponse<AuthResponse>(res);
    if (!res.ok) throw new Error(data.message || "Login failed.");

    if (data.token) await saveToken(data.token, data.refreshToken);
    return data;
  } catch (error: any) {
    // Surface the real error message regardless of error type
    const msg = error?.message || String(error);
    if (
      error.name === "AbortError" ||
      msg.toLowerCase().includes("timed out")
    ) {
      throw new Error(
        BASE_URL.startsWith("https://")
          ? `Server at ${BASE_URL} is not responding. Please try again in a moment.`
          : `Server unreachable at ${BASE_URL}. Check if backend is running and phone is on the same WiFi.`
      );
    }
    if (
      error.name === "TypeError" ||
      msg.toLowerCase().includes("network") ||
      msg.toLowerCase().includes("failed to fetch")
    ) {
      throw new Error(`Cannot connect to ${BASE_URL}. Ensure phone and laptop are on same WiFi network.`);
    }
    throw new Error(msg);
  }
};

// 🔹 Sign in (or sign up) with a Google ID token
export const googleSignIn = async (
  idToken: string,
  acceptedTerms?: boolean
): Promise<AuthResponse> => {
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/google`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ idToken, acceptedTerms }),
  }, AUTH_TIMEOUT_MS);
  const data = await parseJsonResponse<AuthResponse & { requiresSignup?: boolean }>(res);
  if (!res.ok) {
    const error: any = new Error(data.message || "Google sign-in failed.");
    error.requiresSignup = data.requiresSignup;
    throw error;
  }
  if (data.token) await saveToken(data.token, data.refreshToken);
  return data;
};

// 🔹 Register
export const register = async (
  username: string,
  email: string,
  password: string,
  acceptedTerms: boolean,
  referralCode?: string
): Promise<AuthResponse> => {
  try {
    const res = await fetchWithTimeout(`${BASE_URL}/api/auth/register`, {
      method: "POST",
      headers: getHeaders(),
      body: JSON.stringify({ username, email, password, acceptedTerms, referralCode }),
    }, AUTH_TIMEOUT_MS);

    const data = await parseJsonResponse<AuthResponse>(res);
    if (!res.ok) throw new Error(data.message || "Registration failed.");

    if (data.token) await saveToken(data.token, data.refreshToken);
    return data;
  } catch (error: any) {
    if (error.name === "TypeError")
      throw new Error("Network error. Check your connection.");
    throw new Error(error.message);
  }
};

// 🔹 Forgot password: request a reset code by email
export const forgotPassword = async (email: string): Promise<void> => {
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/forgot-password`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ email }),
  }, AUTH_TIMEOUT_MS);
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to request reset code.");
};

// 🔹 Reset password using the emailed code
export const resetPassword = async (
  email: string,
  code: string,
  newPassword: string
): Promise<void> => {
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/reset-password`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ email, code, newPassword }),
  }, AUTH_TIMEOUT_MS);
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to reset password.");
};

export const changePassword = async (
  currentPassword: string,
  newPassword: string
): Promise<void> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/change-password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to change password");
};

export interface CurrentUserInfo {
  _id: string;
  username: string;
  email: string;
  emailVerified: boolean;
  authProvider?: "local" | "google";
}

export const getMe = async (): Promise<CurrentUserInfo> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/me`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to fetch account info");
  return data;
};

export const sendVerificationEmail = async (): Promise<void> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/send-verification-email`, {
    method: "POST",
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to send verification email");
};

export const verifyEmail = async (code: string): Promise<void> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/verify-email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ code }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to verify email");
};

export const changeEmail = async (
  newEmail: string,
  password: string
): Promise<{ email: string }> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/change-email`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ newEmail, password }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to change email");
  return data;
};

export const deleteAccount = async (password?: string): Promise<void> => {
  const authToken = await getToken();
  if (!authToken) throw new Error("User not authenticated");
  const res = await fetchWithTimeout(`${BASE_URL}/api/auth/account`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ password: password || "" }),
  });
  const data = await parseJsonResponse(res);
  if (!res.ok) throw new Error(data.message || "Failed to delete account");
  await clearToken();
};
