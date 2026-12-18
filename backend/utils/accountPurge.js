import User from "../models/userModel.js";
import Profile from "../models/profileModel.js";
import Chat from "../models/chatModel.js";
import Message from "../models/messageModel.js";
import Notification from "../models/notificationModel.js";
import Report from "../models/reportModel.js";
import Ticket from "../models/ticketModel.js";
import ModerationFlag from "../models/moderationFlagModel.js";
import LikeIntro from "../models/likeIntroModel.js";
import RecommendationEvent from "../models/recommendationEventModel.js";
import RecommendationImpression from "../models/recommendationImpressionModel.js";
import { destroyCloudinaryAssets } from "./cloudinaryHelper.js";
import { invalidateAuthUserCache } from "../middleware/authMiddleware.js";

/**
 * Permanently purges a user's personal, social, messaging, recommendation, and
 * media data. Admin compliance/audit records (AuditLog, resolved DeletionRequest)
 * are intentionally retained.
 */
export async function purgeUserAccountData(userId) {
  const profile = await Profile.findOne({ user: userId });

  const mediaUrlsToDelete = [];
  if (profile) {
    if (profile.profileImage) mediaUrlsToDelete.push(profile.profileImage);
    if (Array.isArray(profile.photos)) mediaUrlsToDelete.push(...profile.photos);
    if (profile.verificationPhoto) mediaUrlsToDelete.push(profile.verificationPhoto);
  }

  const userMediaMessages = await Message.find({
    sender: userId,
    $or: [{ "audio.url": { $exists: true } }, { "media.url": { $exists: true } }],
  })
    .select("audio.url media.url")
    .lean();

  for (const m of userMediaMessages) {
    if (m.audio?.url) mediaUrlsToDelete.push(m.audio.url);
    if (m.media?.url) mediaUrlsToDelete.push(m.media.url);
  }

  const pullQuery = profile
    ? {
        $or: [
          { likes: profile._id },
          { passes: profile._id },
          { matches: profile._id },
          { favorites: userId },
          { blockedUsers: userId },
        ],
      }
    : {
        $or: [{ favorites: userId }, { blockedUsers: userId }],
      };

  const pullUpdate = profile
    ? {
        $pull: {
          likes: profile._id,
          passes: profile._id,
          matches: profile._id,
          favorites: userId,
          blockedUsers: userId,
        },
      }
    : {
        $pull: {
          favorites: userId,
          blockedUsers: userId,
        },
      };

  await Profile.updateMany(pullQuery, pullUpdate);
  if (profile) {
    await Profile.deleteOne({ _id: profile._id });
  }

  const chats = await Chat.find({ participants: userId }).select("_id").lean();
  const chatIds = chats.map((c) => c._id);

  await Promise.all([
    chatIds.length > 0
      ? Message.deleteMany({ $or: [{ chat: { $in: chatIds } }, { sender: userId }] })
      : Message.deleteMany({ sender: userId }),
    chatIds.length > 0 ? Chat.deleteMany({ _id: { $in: chatIds } }) : Promise.resolve(),
    Notification.deleteMany({ $or: [{ user: userId }, { fromUser: userId }] }),
    LikeIntro.deleteMany({ $or: [{ fromUser: userId }, { toUser: userId }] }),
    Report.deleteMany({ $or: [{ reporter: userId }, { reportedUser: userId }] }),
    Ticket.deleteMany({ user: userId }),
    ModerationFlag.deleteMany({ user: userId }),
    RecommendationEvent.deleteMany({ $or: [{ user: userId }, { targetUser: userId }] }),
    RecommendationImpression.deleteMany({
      $or: [{ requestingUser: userId }, { candidateUser: userId }],
    }),
  ]);

  await User.findByIdAndDelete(userId);
  invalidateAuthUserCache(userId);

  if (mediaUrlsToDelete.length > 0) {
    destroyCloudinaryAssets(mediaUrlsToDelete).catch((err) => {
      console.error("[Account Deletion] Background Cloudinary cleanup failed:", err);
    });
  }
}
