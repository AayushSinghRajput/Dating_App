import mongoose from "mongoose";

const planSchema = new mongoose.Schema(
  {
    planId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    tier: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    billingInterval: {
      type: String,
      default: "monthly",
      lowercase: true,
      trim: true,
    },
    durationDays: {
      type: Number,
      default: 30,
      min: 0,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: "NPR",
      uppercase: true,
      trim: true,
    },
    discountPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    perks: {
      likesPerDay: { type: Number, default: 20 },
      superLikesPerDay: { type: Number, default: 1 },
      superLikesPerMonth: { type: Number, default: 30 },
      rewindsPerMonth: { type: Number, default: 0 },
      boostsPerDay: { type: Number, default: 0 },
      seeWhoLikedYou: { type: Boolean, default: false },
      priorityMatches: { type: Boolean, default: false },
      passportMode: { type: Boolean, default: false },
      adFree: { type: Boolean, default: false },
    },
    features: [
      {
        title: { type: String, required: true, trim: true },
        description: { type: String, default: "", trim: true },
        includedInFree: { type: Boolean, default: false },
      },
    ],
    active: {
      type: Boolean,
      default: true,
    },
    isPopular: {
      type: Boolean,
      default: false,
    },
    isDefault: {
      type: Boolean,
      default: false,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

const Plan = mongoose.model("Plan", planSchema);
export default Plan;
