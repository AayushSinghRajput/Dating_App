import mongoose from "mongoose";

const planTierSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    badgeText: {
      type: String,
      default: "",
      trim: true,
    },
    accentColor: {
      type: String,
      default: "#e63946",
      trim: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
    isSystem: {
      type: Boolean,
      default: false,
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

const PlanTier = mongoose.model("PlanTier", planTierSchema);
export default PlanTier;
