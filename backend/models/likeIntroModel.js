import mongoose from "mongoose";

const likeIntroSchema = new mongoose.Schema(
  {
    fromUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    toUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    fromProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Profile",
      required: true,
    },
    toProfile: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Profile",
      required: true,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    promptQuestion: {
      type: String,
      trim: true,
      default: "",
    },
    promptAnswer: {
      type: String,
      trim: true,
      default: "",
    },
    isSuperLike: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true }
);

// Only one pending intro per sender -> recipient pair.
likeIntroSchema.index({ fromUser: 1, toUser: 1 }, { unique: true });
likeIntroSchema.index({ toUser: 1, createdAt: -1 });

const LikeIntro = mongoose.model("LikeIntro", likeIntroSchema);
export default LikeIntro;
