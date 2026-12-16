import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: [true, "Please enter username"],
    },
    email: {
      type: String,
      required: [true, "Please enter email"],
      unique: true,
    },
    password: {
      type: String,
      required: function () {
        return this.authProvider === "local";
      },
      minlength: 6,
    },
    authProvider: {
      type: String,
      enum: ["local", "google"],
      default: "local",
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
    },
    termsAcceptedAt: {
      type: Date,
      required: [true, "You must accept the Terms of Service to register"],
    },
    resetPasswordToken: {
      type: String,
      select: false,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    resetPasswordAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    notificationPreferences: {
      like: { type: Boolean, default: true },
      super_like: { type: Boolean, default: true },
      match: { type: Boolean, default: true },
      missed_call: { type: Boolean, default: true },
      favorite: { type: Boolean, default: true },
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerificationCode: {
      type: String,
      select: false,
    },
    emailVerificationExpires: {
      type: Date,
      select: false,
    },
    emailVerificationAttempts: {
      type: Number,
      default: 0,
      select: false,
    },
    emergencyContacts: [
      {
        name: { type: String, required: true },
        phone: { type: String, required: true },
      },
    ],
    isPremium: {
      type: Boolean,
      default: false,
    },
    currentPlan: {
      type: String,
      default: "free",
      trim: true,
    },
    premiumStartedAt: {
      type: Date,
    },
    premiumExpiresAt: {
      type: Date,
    },
    referralCode: {
      type: String,
      unique: true,
      sparse: true,
    },
    referredBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    referralCount: {
      type: Number,
      default: 0,
    },
    bonusSuperLikes: {
      type: Number,
      default: 0,
      min: 0,
    },
    isAdmin: {
      type: Boolean,
      default: false,
    },
    adminRole: {
      type: String,
      enum: ["superadmin", "moderator", "analyst", "support", "none"],
      default: "none",
    },
    banned: {
      type: Boolean,
      default: false,
    },
    bannedAt: {
      type: Date,
    },
    banReason: {
      type: String,
    },
    frozen: {
      type: Boolean,
      default: false,
    },
    frozenAt: {
      type: Date,
    },
    frozenReason: {
      type: String,
    },
    lastActiveAt: {
      type: Date,
    },
    pushTokens: {
      type: [String],
      default: [],
    },
    isShadowbanned: {
      type: Boolean,
      default: false,
    },
    shadowbanReason: {
      type: String,
      default: "",
    },
    shadowbannedAt: {
      type: Date,
    },
    trustScore: {
      type: Number,
      default: 100,
      min: 0,
      max: 100,
    },
    deviceId: {
      type: String,
      sparse: true,
    },
    hardwareFingerprint: {
      type: String,
      sparse: true,
    },
    lastIp: {
      type: String,
      default: "",
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    refreshTokens: {
      type: [
        {
          tokenHash: { type: String, required: true },
          expiresAt: { type: Date, required: true },
          createdAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

// DAU/WAU + retention aggregations filter on both of these (see
// adminAnalyticsController.js); admin user search sorts by createdAt.
userSchema.index({ lastActiveAt: 1 });
userSchema.index({ createdAt: -1 });
userSchema.index({ banned: 1 });
userSchema.index({ isPremium: 1, premiumExpiresAt: 1 });
userSchema.index({ isShadowbanned: 1 });
userSchema.index({ trustScore: 1 });

// Hash password before saving
userSchema.pre("save", async function (next) {
  if (!this.isModified("password")) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare entered password with hashed password
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

const User = mongoose.model("User", userSchema);
export default User;
