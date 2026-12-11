import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    provider: {
      type: String,
      required: true,
      trim: true,
    },
    plan: {
      type: String,
      enum: ["premium_monthly"],
      default: "premium_monthly",
    },
    amount: {
      type: Number,
      required: true,
    },
    currency: {
      type: String,
      default: "NPR",
    },
    status: {
      type: String,
      enum: ["pending", "completed", "failed", "expired", "cancelled"],
      default: "pending",
    },
    transactionUuid: {
      type: String,
      required: true,
      unique: true,
    },
    providerRef: {
      type: String,
    },
    expiresAt: {
      type: Date,
    },
    settledAt: {
      type: Date,
    },
    cancelReason: {
      type: String,
      enum: ["user", "back", "closed"],
    },
    providerMeta: {
      type: mongoose.Schema.Types.Mixed,
    },
    idempotencyKey: {
      type: String,
      trim: true,
    },
    refundStatus: {
      type: String,
      enum: ["none", "requested", "approved", "rejected"],
      default: "none",
    },
    refundNote: {
      type: String,
    },
    refundedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

transactionSchema.index({ user: 1, createdAt: -1 });
transactionSchema.index({ status: 1, createdAt: -1 });
transactionSchema.index({ provider: 1, status: 1, expiresAt: 1 });
transactionSchema.index(
  { user: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);

const Transaction = mongoose.model("Transaction", transactionSchema);
export default Transaction;
