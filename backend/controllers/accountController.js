import User from "../models/userModel.js";
import { purgeUserAccountData } from "../utils/accountPurge.js";

// @desc    Get the logged-in user's basic account info
// @route   GET /api/auth/me
// @access  Private
export const getCurrentUser = async (req, res) => {
  const user = await User.findById(req.user.id).select(
    "username email emailVerified isPremium premiumExpiresAt authProvider"
  );
  if (!user) return res.status(404).json({ message: "User not found" });
  res.status(200).json(user);
};

// @desc    Permanently delete the logged-in user's account and all associated data
// @route   DELETE /api/auth/account
// @access  Private
export const deleteAccount = async (req, res) => {
  const userId = req.user.id;
  const { password } = req.body;

  const user = await User.findById(userId);
  if (!user) return res.status(404).json({ message: "User not found" });

  const isGoogleUser = user.authProvider === "google" || (user.googleId && !user.password);

  if (!isGoogleUser) {
    if (!password) {
      return res.status(400).json({ message: "Password is required to delete your account" });
    }
    if (!(await user.matchPassword(password))) {
      return res.status(401).json({ message: "Incorrect password" });
    }
  }

  await purgeUserAccountData(userId);

  res.status(200).json({ message: "Account deleted successfully" });
};
