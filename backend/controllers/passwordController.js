import crypto from "crypto";
import User from "../models/userModel.js";
import { sendPasswordResetEmail } from "../utils/email.js";
import { invalidateAuthUserCache } from "../middleware/authMiddleware.js";

// @desc    Request a password reset code by email
// @route   POST /api/auth/forgot-password
export const forgotPassword = async (req, res) => {
  const { email } = req.body;
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!normalizedEmail) {
    return res.status(400).json({ message: "Email is required" });
  }

  const user = await User.findOne({ email: normalizedEmail });

  // Always respond the same way whether or not the email is registered,
  // so this endpoint can't be used to check which emails have accounts.
  if (user) {
    const code = String(crypto.randomInt(100000, 1000000));
    const hashedCode = crypto.createHash("sha256").update(code).digest("hex");

    user.resetPasswordToken = hashedCode;
    user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    user.resetPasswordAttempts = 0;
    await user.save();

    try {
      await sendPasswordResetEmail(user.email, code);
    } catch (emailError) {
      console.error("Error sending reset email:", emailError);
    }
  }

  res.status(200).json({
    message: "If an account with that email exists, we've sent a reset code.",
  });
};

// @desc    Reset password using the emailed code
// @route   POST /api/auth/reset-password
export const resetPassword = async (req, res) => {
  const { email, code, newPassword } = req.body;
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";

  if (!normalizedEmail || !code || !newPassword) {
    return res.status(400).json({ message: "Email, code, and new password are required" });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: "Password must be at least 6 characters" });
  }

  const hashedCode = crypto.createHash("sha256").update(String(code)).digest("hex");

  const user = await User.findOne({ email: normalizedEmail }).select(
    "+resetPasswordToken +resetPasswordExpires +resetPasswordAttempts"
  );

  if (
    !user ||
    !user.resetPasswordToken ||
    !user.resetPasswordExpires ||
    user.resetPasswordExpires <= new Date()
  ) {
    return res.status(400).json({ message: "Invalid or expired reset code" });
  }

  if ((user.resetPasswordAttempts || 0) >= 5) {
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    user.resetPasswordAttempts = 0;
    await user.save();
    return res.status(429).json({ message: "Too many failed attempts. Please request a new reset code." });
  }

  if (user.resetPasswordToken !== hashedCode) {
    user.resetPasswordAttempts = (user.resetPasswordAttempts || 0) + 1;
    if (user.resetPasswordAttempts >= 5) {
      user.resetPasswordToken = undefined;
      user.resetPasswordExpires = undefined;
    }
    await user.save();
    return res.status(400).json({ message: "Invalid or expired reset code" });
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  user.resetPasswordAttempts = 0;
  await user.save();
  invalidateAuthUserCache(user._id);

  res.status(200).json({ message: "Password reset successfully" });
};

// @desc    Change password for the logged-in user
// @route   POST /api/auth/change-password
// @access  Private
export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: "Current and new password are required" });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ message: "New password must be at least 6 characters" });
  }

  const user = await User.findById(req.user.id);
  if (!user || !(await user.matchPassword(currentPassword))) {
    return res.status(401).json({ message: "Current password is incorrect" });
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  invalidateAuthUserCache(user._id);

  res.status(200).json({ message: "Password changed successfully" });
};
