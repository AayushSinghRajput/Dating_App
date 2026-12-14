import crypto from "crypto";
import User from "../models/userModel.js";
import { sendEmailVerificationEmail } from "../utils/email.js";

// @desc    Send a verification code to the logged-in user's current email
// @route   POST /api/auth/send-verification-email
// @access  Private
export const sendVerificationEmail = async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user) return res.status(404).json({ message: "User not found" });

  if (user.emailVerified) {
    return res.status(400).json({ message: "Email is already verified" });
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const hashedCode = crypto.createHash("sha256").update(code).digest("hex");

  user.emailVerificationCode = hashedCode;
  user.emailVerificationExpires = new Date(Date.now() + 15 * 60 * 1000);
  user.emailVerificationAttempts = 0;
  await user.save();

  try {
    await sendEmailVerificationEmail(user.email, code);
  } catch (err) {
    console.error("[EmailVerification] Failed to send code:", err);
    return res.status(500).json({
      message: err.message || "Failed to send verification email. Please try again later.",
    });
  }

  res.status(200).json({ message: "Verification code sent" });
};

// @desc    Verify the logged-in user's email using the emailed code
// @route   POST /api/auth/verify-email
// @access  Private
export const verifyEmail = async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ message: "Code is required" });

  const hashedCode = crypto.createHash("sha256").update(String(code)).digest("hex");

  const user = await User.findById(req.user.id).select(
    "+emailVerificationCode +emailVerificationExpires +emailVerificationAttempts"
  );

  if (
    !user ||
    !user.emailVerificationCode ||
    !user.emailVerificationExpires ||
    user.emailVerificationExpires <= new Date()
  ) {
    return res.status(400).json({ message: "Invalid or expired verification code" });
  }

  if ((user.emailVerificationAttempts || 0) >= 5) {
    user.emailVerificationCode = undefined;
    user.emailVerificationExpires = undefined;
    user.emailVerificationAttempts = 0;
    await user.save();
    return res.status(429).json({ message: "Too many failed attempts. Please request a new verification code." });
  }

  if (user.emailVerificationCode !== hashedCode) {
    user.emailVerificationAttempts = (user.emailVerificationAttempts || 0) + 1;
    if (user.emailVerificationAttempts >= 5) {
      user.emailVerificationCode = undefined;
      user.emailVerificationExpires = undefined;
    }
    await user.save();
    return res.status(400).json({ message: "Invalid or expired verification code" });
  }

  user.emailVerified = true;
  user.emailVerificationCode = undefined;
  user.emailVerificationExpires = undefined;
  user.emailVerificationAttempts = 0;
  await user.save();

  res.status(200).json({ message: "Email verified successfully" });
};

// @desc    Change the logged-in user's email (requires password confirmation
//          and resets verification status, since the new address is unverified)
// @route   POST /api/auth/change-email
// @access  Private
export const changeEmail = async (req, res) => {
  const { newEmail, password } = req.body;
  const normalizedEmail = typeof newEmail === "string" ? newEmail.trim().toLowerCase() : "";
  if (!normalizedEmail || !password) {
    return res.status(400).json({ message: "New email and password are required" });
  }

  const user = await User.findById(req.user.id);
  if (!user || !(await user.matchPassword(password))) {
    return res.status(401).json({ message: "Incorrect password" });
  }

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    return res.status(400).json({ message: "That email is already in use" });
  }

  user.email = normalizedEmail;
  user.emailVerified = false;
  await user.save();

  res.status(200).json({ message: "Email updated. Please verify your new email.", email: user.email });
};
