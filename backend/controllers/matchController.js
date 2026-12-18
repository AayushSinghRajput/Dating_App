import Profile from "../models/profileModel.js";
import Chat from "../models/chatModel.js";
import Message from "../models/messageModel.js";
import LikeIntro from "../models/likeIntroModel.js";
import { deleteIntrosBetween } from "../utils/matchGate.js";
import { logEvent } from "../services/recommendation/eventLogger.js";
import { getUserPlanEntitlements } from "../utils/premium.js";

/**
 * Unmatch a user
 * - Removes each other from likes[] and matches[]
 * - Deletes the chat and message history between them
 */
export const unmatchProfile = async (req, res) => {
  const { targetUserId } = req.body;
  const currentUserId = req.user.id;

  if (!targetUserId) {
    return res.status(400).json({ message: "targetUserId is required" });
  }

  const [currentProfile, targetProfile] = await Promise.all([
    Profile.findOne({ user: currentUserId }),
    Profile.findOne({ user: targetUserId }),
  ]);

  if (!currentProfile || !targetProfile) {
    return res.status(404).json({ message: "Profile not found" });
  }

  currentProfile.matches = currentProfile.matches.filter(
    (id) => id.toString() !== targetProfile._id.toString()
  );
  currentProfile.likes = currentProfile.likes.filter(
    (id) => id.toString() !== targetProfile._id.toString()
  );
  targetProfile.matches = targetProfile.matches.filter(
    (id) => id.toString() !== currentProfile._id.toString()
  );
  targetProfile.likes = targetProfile.likes.filter(
    (id) => id.toString() !== currentProfile._id.toString()
  );

  await Promise.all([currentProfile.save(), targetProfile.save()]);

  const chat = await Chat.findOne({
    participants: { $all: [currentUserId, targetUserId] },
  });

  if (chat) {
    await Message.deleteMany({ chat: chat._id });
    await Chat.findByIdAndDelete(chat._id);
  }
  await deleteIntrosBetween(currentUserId, targetUserId);

  req.app.get("io")?.to(targetUserId).emit("unmatched", {
    byUserId: currentUserId,
    chatId: chat?._id,
  });

  logEvent(currentUserId, targetUserId, "UNMATCH");

  res.status(200).json({ message: "Unmatched successfully" });
};

/**
 * Get profiles that have liked the current user but aren't matched yet
 */
export const getLikedByProfiles = async (req, res) => {
  const currentUserId = req.user.id;
  const entitlements = await getUserPlanEntitlements(currentUserId);
  if (!entitlements.perks.seeWhoLikedYou) {
    return res.status(403).json({
      message: "Seeing who liked you is currently unavailable.",
    });
  }

  const currentProfile = await Profile.findOne({ user: currentUserId });

  if (!currentProfile) return res.status(404).json({ message: "Profile not found" });

  const blockedByMe = (currentProfile.blockedUsers || []).map((id) => id.toString());

  const likedByProfiles = await Profile.find({
    likes: currentProfile._id,
    _id: { $nin: currentProfile.matches },
  }).populate("user", "username");

  const visible = likedByProfiles.filter((p) => {
    const otherUserId = p.user?._id?.toString();
    if (!otherUserId) return false;
    const iBlockedThem = blockedByMe.includes(otherUserId);
    const theyBlockedMe = p.blockedUsers.some((id) => id.toString() === currentUserId);
    return !iBlockedThem && !theyBlockedMe;
  });

  const intros = await LikeIntro.find({ toUser: currentUserId })
    .select("fromUser text promptQuestion promptAnswer")
    .lean();
  const introByFromUser = new Map(intros.map((i) => [i.fromUser.toString(), i]));

  const profiles = visible.map((p) => {
    const otherUserId = p.user?._id?.toString();
    const intro = otherUserId ? introByFromUser.get(otherUserId) : null;
    return {
      id: p._id,
      userId: p.user?._id,
      name: p.name || p.user?.username,
      age: p.age,
      profileImage: p.profileImage,
      photos: p.photos || [],
      location: p.location,
      aboutMe: p.aboutMe,
      profession: p.profession,
      prompts: p.prompts || [],
      hobbies: p.hobbies || [],
      education: p.education,
      relationshipGoals: p.relationshipGoals,
      isVerified: Boolean(p.verified),
      isSuperLike: p.superLikes.some((id) => id.toString() === currentProfile._id.toString()),
      introMessage: intro?.text || undefined,
      promptQuestion: intro?.promptQuestion || undefined,
      promptAnswer: intro?.promptAnswer || undefined,
    };
  });

  res.status(200).json({ profiles });
};

/**
 * Get all matches for the logged-in user
 */
export const getMatches = async (req, res) => {
  const currentUserId = req.user.id;
  const currentProfile = await Profile.findOne({ user: currentUserId }).populate({
    path: "matches",
    select: "user name profileImage photos location age aboutMe profession blockedUsers",
    populate: { path: "user", select: "username" },
  });

  if (!currentProfile) return res.status(404).json({ message: "Profile not found" });

  const blockedByMe = (currentProfile.blockedUsers || []).map((id) => id.toString());

  const validMatches = (currentProfile.matches || [])
    .filter((p) => {
      if (!p || !p.user) return false;
      const otherUserId = p.user._id ? p.user._id.toString() : p.user.toString();
      const iBlockedThem = blockedByMe.includes(otherUserId);
      const theyBlockedMe = (p.blockedUsers || []).some((id) => id.toString() === currentUserId);
      return !iBlockedThem && !theyBlockedMe;
    })
    .map((p) => ({
      id: p._id,
      userId: p.user._id ? p.user._id.toString() : p.user.toString(),
      name: p.name || p.user?.username || "Match",
      age: p.age,
      profileImage: p.profileImage,
      photos: p.photos || [],
      location: p.location,
      aboutMe: p.aboutMe,
      profession: p.profession,
    }));

  res.status(200).json({ matches: validMatches });
};
