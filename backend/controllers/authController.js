import User from "../models/userModel.js";
import {
  generateToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashRefreshToken,
} from "../utils/generate_token.js";
import { generateUniqueReferralCode, applyReferralReward } from "../utils/referral.js";
import { checkDeviceBlacklist } from "../utils/deviceCheck.js";
import { escapeRegex } from "../utils/escapeRegex.js";

const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_REFRESH_TOKENS = 5;

async function issueSessionTokens(user) {
  const now = new Date();
  const active = (user.refreshTokens || []).filter((rt) => rt.expiresAt > now);
  const version = user.tokenVersion ?? 0;
  const token = generateToken(user._id, version);
  const refreshToken = generateRefreshToken(user._id, version);

  active.push({
    tokenHash: hashRefreshToken(refreshToken),
    expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    createdAt: now,
  });

  user.refreshTokens = active.slice(-MAX_ACTIVE_REFRESH_TOKENS);
  await user.save();
  return { token, refreshToken };
}

function getClientDeviceInfo(req) {
  const deviceId = (req.headers["x-device-id"] || req.body?.deviceId || "").toString().trim();
  const hardwareFingerprint = (req.headers["x-hardware-fingerprint"] || req.body?.hardwareFingerprint || "").toString().trim();
  const ip = (req.ip || req.socket?.remoteAddress || "").trim();
  return { deviceId, hardwareFingerprint, ip };
}

// @desc    Register user
// @route   POST /api/auth/register
export const registerUser = async (req, res) => {
  const { username, email, password, acceptedTerms, referralCode } = req.body;
  const { deviceId, hardwareFingerprint, ip } = getClientDeviceInfo(req);

  // Check if device or IP is blacklisted
  const blacklisted = await checkDeviceBlacklist(req);
  if (blacklisted) {
    return res.status(403).json({
      message: `Access denied. This device has been suspended (${blacklisted.reason || "Policy violation"}).`,
      banned: true,
    });
  }

  if (!username || !email || !password)
    return res.status(400).json({ message: "All fields are required" });

  if (!acceptedTerms)
    return res.status(400).json({
      message: "You must confirm you are 18+ and accept the Terms of Service.",
    });

  const normalizedEmail = email.trim().toLowerCase();
  const userExists = await User.findOne({
    email: { $regex: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i") },
  });
  if (userExists) return res.status(400).json({ message: "User already exists" });

  let referrer = null;
  if (referralCode) {
    referrer = await User.findOne({ referralCode: referralCode.trim().toUpperCase() });
  }

  const user = await User.create({
    username,
    email: normalizedEmail,
    password,
    termsAcceptedAt: new Date(),
    isPremium: false,
    currentPlan: "free",
    referralCode: await generateUniqueReferralCode(),
    referredBy: referrer?._id,
    deviceId: deviceId || undefined,
    hardwareFingerprint: hardwareFingerprint || undefined,
    lastIp: ip || undefined,
  });

  if (referrer) {
    await applyReferralReward(referrer._id, { deviceId, hardwareFingerprint, ip }, user._id);
  }

  const { token, refreshToken } = await issueSessionTokens(user);

  res.status(201).json({
    _id: user._id,
    username: user.username,
    email: user.email,
    isAdmin: Boolean(user.isAdmin),
    token,
    refreshToken,
  });
};

// @desc    Login user
// @route   POST /api/auth/login
export const loginUser = async (req, res) => {
  const { email, password } = req.body;
  const { deviceId, hardwareFingerprint, ip } = getClientDeviceInfo(req);

  // Check if device or IP is blacklisted
  const blacklisted = await checkDeviceBlacklist(req);
  if (blacklisted) {
    return res.status(403).json({
      message: `Access denied. This device has been suspended (${blacklisted.reason || "Policy violation"}).`,
      banned: true,
    });
  }

  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required" });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({
    email: { $regex: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i") },
  });
  if (user && !user.password) {
    return res.status(401).json({
      message: "This account signs in with Google. Please use 'Continue with Google'.",
    });
  }
  if (user && (await user.matchPassword(password))) {
    if (user.banned) {
      return res.status(403).json({ message: "Your account has been suspended.", banned: true });
    }
    if (user.frozen) {
      return res.status(403).json({
        message: user.frozenReason || "Your account has been temporarily frozen by an administrator.",
        frozen: true,
      });
    }

    // Update user device and IP records
    if (deviceId && user.deviceId !== deviceId) user.deviceId = deviceId;
    if (hardwareFingerprint && user.hardwareFingerprint !== hardwareFingerprint) user.hardwareFingerprint = hardwareFingerprint;
    if (ip && user.lastIp !== ip) user.lastIp = ip;
    const { token, refreshToken } = await issueSessionTokens(user);

    return res.json({
      _id: user._id,
      username: user.username,
      email: user.email,
      isAdmin: Boolean(user.isAdmin),
      user: {
        id: user._id,
        _id: user._id,
        username: user.username,
        email: user.email,
        isAdmin: Boolean(user.isAdmin),
      },
      token,
      refreshToken,
    });
  }
  res.status(401).json({ message: "Invalid email or password" });
};

// @desc    Sign in (or sign up) with a Google ID token obtained on the client
// @route   POST /api/auth/google
// @access  Public
export const googleAuth = async (req, res) => {
  const { idToken, acceptedTerms } = req.body;
  const { deviceId, hardwareFingerprint, ip } = getClientDeviceInfo(req);

  // Check if device or IP is blacklisted
  const blacklisted = await checkDeviceBlacklist(req);
  if (blacklisted) {
    return res.status(403).json({
      message: `Access denied. This device has been suspended (${blacklisted.reason || "Policy violation"}).`,
      banned: true,
    });
  }

  if (!idToken) return res.status(400).json({ message: "idToken is required" });

  const verifyRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`
  );
  if (!verifyRes.ok) {
    return res.status(401).json({ message: "Invalid Google token" });
  }
  const payload = await verifyRes.json();

  const allowedAudiences = [
    process.env.GOOGLE_CLIENT_ID,
    process.env.ANDROID_GOOGLE_CLIENT_ID,
  ]
    .flatMap((id) => (id ? id.split(",").map((s) => s.trim()) : []))
    .filter(Boolean);

  if (process.env.NODE_ENV === "production" && allowedAudiences.length === 0) {
    return res.status(500).json({ message: "Google OAuth audience is not configured" });
  }
  if (allowedAudiences.length > 0 && !allowedAudiences.includes(payload.aud)) {
    return res.status(401).json({ message: "Invalid Google token audience" });
  }
  if (!payload.email) {
    return res.status(400).json({ message: "This Google account has no email" });
  }

  const normalizedGoogleEmail = payload.email.trim().toLowerCase();
  const isEmailVerified = payload.email_verified === "true" || payload.email_verified === true;
  let user = await User.findOne(
    isEmailVerified
      ? { $or: [{ googleId: payload.sub }, { email: normalizedGoogleEmail }] }
      : { googleId: payload.sub }
  );

  if (!user) {
    if (!acceptedTerms) {
      return res.status(403).json({
        message: "Please create an account and accept the Terms of Service first.",
        requiresSignup: true,
      });
    }
    user = await User.create({
      username: payload.name || normalizedGoogleEmail.split("@")[0],
      email: normalizedGoogleEmail,
      googleId: payload.sub,
      authProvider: "google",
      termsAcceptedAt: new Date(),
      isPremium: false,
      currentPlan: "free",
      referralCode: await generateUniqueReferralCode(),
      emailVerified: payload.email_verified === "true" || payload.email_verified === true,
      deviceId: deviceId || undefined,
      hardwareFingerprint: hardwareFingerprint || undefined,
      lastIp: ip || undefined,
    });
  } else {
    if (user.banned) {
      return res.status(403).json({ message: "Your account has been suspended.", banned: true });
    }
    if (user.frozen) {
      return res.status(403).json({
        message: user.frozenReason || "Your account has been temporarily frozen by an administrator.",
        frozen: true,
      });
    }
    if (!user.googleId) {
      user.googleId = payload.sub;
    }
    if (deviceId && user.deviceId !== deviceId) user.deviceId = deviceId;
    if (hardwareFingerprint && user.hardwareFingerprint !== hardwareFingerprint) user.hardwareFingerprint = hardwareFingerprint;
    if (ip && user.lastIp !== ip) user.lastIp = ip;
    await user.save();
  }

  const { token, refreshToken } = await issueSessionTokens(user);

  res.status(200).json({
    _id: user._id,
    username: user.username,
    email: user.email,
    token,
    refreshToken,
  });
};

// @desc    Rotate refresh token and issue a fresh short-lived access token
// @route   POST /api/auth/refresh
// @access  Public
export const refreshAccessToken = async (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken || typeof refreshToken !== "string") {
    return res.status(400).json({ message: "Refresh token is required" });
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(refreshToken);
  } catch {
    return res.status(401).json({ message: "Invalid or expired refresh token" });
  }

  if (decoded?.type !== "refresh" || !decoded?.id) {
    return res.status(401).json({ message: "Invalid refresh token" });
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    return res.status(401).json({ message: "User not found" });
  }
  if (user.banned) {
    return res.status(403).json({ message: "Your account has been suspended.", banned: true });
  }
  if (user.frozen) {
    return res.status(403).json({
      message: user.frozenReason || "Your account has been temporarily frozen by an administrator.",
      frozen: true,
    });
  }
  if ((user.tokenVersion ?? 0) !== (decoded.tokenVersion ?? 0)) {
    return res.status(401).json({ message: "Session revoked. Please log in again." });
  }

  const tokenHash = hashRefreshToken(refreshToken);
  const now = new Date();
  const matchIdx = (user.refreshTokens || []).findIndex(
    (rt) => rt.tokenHash === tokenHash && rt.expiresAt > now
  );

  // Reuse / stolen token detection: revoke all active sessions for this user.
  if (matchIdx === -1) {
    user.refreshTokens = [];
    await user.save();
    return res.status(401).json({ message: "Refresh token invalid or reused. Please log in again." });
  }

  user.refreshTokens.splice(matchIdx, 1);
  const tokens = await issueSessionTokens(user);
  return res.status(200).json(tokens);
};

// @desc    Revoke a refresh token on logout
// @route   POST /api/auth/logout
// @access  Public
export const logoutUser = async (req, res) => {
  const { refreshToken } = req.body || {};
  if (refreshToken && typeof refreshToken === "string") {
    try {
      const decoded = verifyRefreshToken(refreshToken);
      if (decoded?.id) {
        const tokenHash = hashRefreshToken(refreshToken);
        await User.findByIdAndUpdate(decoded.id, {
          $pull: { refreshTokens: { tokenHash } },
        });
      }
    } catch {
      // Best-effort revocation; ignore invalid/expired tokens on logout.
    }
  }
  return res.status(200).json({ message: "Logged out" });
};
