import Profile from "../models/profileModel.js";
import User from "../models/userModel.js";
import LikeIntro from "../models/likeIntroModel.js";
import { sendNotification } from "../utils/notify.js";
import { moderateContent } from "../utils/moderation.js";
import { seedIntrosOnMatch } from "../utils/matchGate.js";
import { logEvent } from "../services/recommendation/eventLogger.js";
import {
  getUserPlanEntitlements,
  resetIfNewDay,
  UNLIMITED_THRESHOLD,
} from "../utils/premium.js";

const MAX_INTRO_LENGTH = 300;

async function parseAndModerateIntro(rawIntro, rawPrompt) {
  if (typeof rawIntro !== "string" || !rawIntro.trim()) {
    return { ok: true, intro: null };
  }
  const trimmed = rawIntro.trim();
  if (trimmed.length > MAX_INTRO_LENGTH) {
    return {
      ok: false,
      status: 400,
      message: `Intro message must be ${MAX_INTRO_LENGTH} characters or fewer.`,
    };
  }
  const moderation = await moderateContent(trimmed);
  if (moderation.blocked) {
    return {
      ok: false,
      status: 400,
      message: moderation.reason || "Your intro message was blocked by our content filter.",
    };
  }
  return {
    ok: true,
    intro: {
      text: moderation.text,
      promptQuestion: String(rawPrompt?.question || "").trim().slice(0, 200),
      promptAnswer: String(rawPrompt?.answer || "").trim().slice(0, MAX_INTRO_LENGTH),
    },
  };
}

// Shared by likeProfile/superLikeProfile: adds the mutual-match check,
// persists or seeds any intro note, records lastSwipe, and fires notifications.
async function finalizeLike(
  req,
  currentProfile,
  targetProfileId,
  notificationType,
  { intro = null, isSuperLike = false } = {}
) {
  const targetProfile = await Profile.findById(targetProfileId);
  let isMatch = false;

  if (targetProfile && targetProfile.likes.includes(currentProfile._id)) {
    currentProfile.matches.addToSet(targetProfile._id);
    targetProfile.matches.addToSet(currentProfile._id);
    currentProfile.lastSwipe.matched = true;
    await currentProfile.save();
    await targetProfile.save();
    isMatch = true;
  }

  const io = req.app.get("io");
  const currentUserId = currentProfile.user;
  if (targetProfile) {
    if (isMatch) {
      await seedIntrosOnMatch({
        io,
        userAId: currentUserId,
        userBId: targetProfile.user,
        inlineIntro: intro ? { senderId: currentUserId, ...intro } : null,
      });

      await Promise.all([
        sendNotification(io, { userId: targetProfile.user, type: "match", fromUserId: currentUserId }),
        sendNotification(io, { userId: currentUserId, type: "match", fromUserId: targetProfile.user }),
        logEvent(currentUserId, targetProfile.user, "MATCH"),
        logEvent(targetProfile.user, currentUserId, "MATCH"),
      ]);
    } else {
      if (intro) {
        await LikeIntro.findOneAndUpdate(
          { fromUser: currentUserId, toUser: targetProfile.user },
          {
            $set: {
              fromProfile: currentProfile._id,
              toProfile: targetProfile._id,
              text: intro.text,
              promptQuestion: intro.promptQuestion,
              promptAnswer: intro.promptAnswer,
              isSuperLike,
            },
          },
          { upsert: true, new: true }
        );
      }

      await sendNotification(io, {
        userId: targetProfile.user,
        type: notificationType,
        fromUserId: currentUserId,
        introPreview: intro?.text,
      });
    }
  }

  return { isMatch, targetProfile };
}

/**
 * Like a profile
 * - Adds targetProfileId to likes[]
 * - If the target has already liked you, create a match
 */
export const likeProfile = async (req, res) => {
  const { targetProfileId, introMessage, prompt } = req.body;
  const currentUserId = req.user.id;

  const introResult = await parseAndModerateIntro(introMessage, prompt);
  if (!introResult.ok) {
    return res.status(introResult.status).json({ message: introResult.message });
  }

  const currentProfile = await Profile.findOne({ user: currentUserId });

  if (!currentProfile) return res.status(404).json({ message: "Current profile not found" });

  if (currentProfile.likes?.includes(targetProfileId)) {
    return res.status(200).json({ message: "Already liked this profile" });
  }

  const entitlements = await getUserPlanEntitlements(currentUserId);
  const dailyLikeLimit = entitlements.perks.likesPerDay;
  resetIfNewDay(currentProfile, "likesUsedToday", "likesDate");
  if (currentProfile.isModified("likesDate")) {
    await Profile.updateOne(
      { _id: currentProfile._id, likesDate: { $ne: currentProfile.likesDate } },
      { $set: { likesUsedToday: 0, likesDate: currentProfile.likesDate } }
    );
  }

  const likeFilter = {
    _id: currentProfile._id,
    likes: { $ne: targetProfileId },
  };
  if (dailyLikeLimit < UNLIMITED_THRESHOLD) {
    likeFilter.likesUsedToday = { $lt: dailyLikeLimit };
  }

  const updatedProfile = await Profile.findOneAndUpdate(
    likeFilter,
    {
      $inc: { likesUsedToday: 1 },
      $addToSet: { likes: targetProfileId },
      $set: {
        lastSwipe: {
          targetProfile: targetProfileId,
          action: "like",
          matched: false,
          swipedAt: new Date(),
        },
      },
    },
    { new: true }
  );

  if (!updatedProfile) {
    return res.status(403).json({
      message: `You've used all ${dailyLikeLimit} daily likes for today. More unlock tomorrow.`,
      limitReached: true,
    });
  }

  const { isMatch, targetProfile } = await finalizeLike(req, updatedProfile, targetProfileId, "like", {
    intro: introResult.intro,
    isSuperLike: false,
  });
  if (targetProfile) logEvent(currentUserId, targetProfile.user, "LIKE");

  res.status(200).json({
    message: isMatch
      ? "It's a Match! 🎉"
      : introResult.intro
        ? "Intro sent with your Like!"
        : "Profile liked",
    match: isMatch,
    introSent: Boolean(introResult.intro && !isMatch),
  });
};

/**
 * Super Like a profile
 * - Counts as a regular like (for matching) plus flags it in superLikes[]
 * - Sends a distinct "super_like" notification (unless it's already a match)
 * - Uses daily quota first, then falls back to persistent referral bonus Super Likes
 */
export const superLikeProfile = async (req, res) => {
  const { targetProfileId, introMessage, prompt } = req.body;
  const currentUserId = req.user.id;

  const introResult = await parseAndModerateIntro(introMessage, prompt);
  if (!introResult.ok) {
    return res.status(introResult.status).json({ message: introResult.message });
  }

  const currentProfile = await Profile.findOne({ user: currentUserId });

  if (!currentProfile) return res.status(404).json({ message: "Current profile not found" });

  if (currentProfile.superLikes?.includes(targetProfileId)) {
    return res.status(200).json({ message: "Already super liked this profile" });
  }

  const entitlements = await getUserPlanEntitlements(currentUserId);
  const dailyLimit = entitlements.perks.superLikesPerDay;
  resetIfNewDay(currentProfile, "superLikesUsedToday", "superLikesDate");
  if (currentProfile.isModified("superLikesDate")) {
    await Profile.updateOne(
      { _id: currentProfile._id, superLikesDate: { $ne: currentProfile.superLikesDate } },
      { $set: { superLikesUsedToday: 0, superLikesDate: currentProfile.superLikesDate } }
    );
  }

  const superLikeFilter = { _id: currentProfile._id };
  if (dailyLimit < UNLIMITED_THRESHOLD) {
    superLikeFilter.superLikesUsedToday = { $lt: dailyLimit };
  }

  let updatedProfile = await Profile.findOneAndUpdate(
    superLikeFilter,
    {
      $inc: { superLikesUsedToday: 1 },
      $addToSet: { likes: targetProfileId, superLikes: targetProfileId },
      $set: {
        lastSwipe: {
          targetProfile: targetProfileId,
          action: "like",
          matched: false,
          swipedAt: new Date(),
        },
      },
    },
    { new: true }
  );

  // Fall back to persistent referral bonus Super Likes when today's daily quota is exhausted.
  if (!updatedProfile) {
    const bonusUser = await User.findOneAndUpdate(
      { _id: currentUserId, bonusSuperLikes: { $gt: 0 } },
      { $inc: { bonusSuperLikes: -1 } },
      { new: true }
    );
    if (bonusUser) {
      updatedProfile = await Profile.findOneAndUpdate(
        { _id: currentProfile._id },
        {
          $addToSet: { likes: targetProfileId, superLikes: targetProfileId },
          $set: {
            lastSwipe: {
              targetProfile: targetProfileId,
              action: "like",
              matched: false,
              swipedAt: new Date(),
            },
          },
        },
        { new: true }
      );
      if (!updatedProfile) {
        await User.updateOne({ _id: currentUserId }, { $inc: { bonusSuperLikes: 1 } });
      }
    }
  }

  if (!updatedProfile) {
    return res.status(403).json({
      message: "You've used all your Super Likes for today. Invite friends to earn bonus Super Likes or check back tomorrow.",
      limitReached: true,
    });
  }

  const { isMatch, targetProfile } = await finalizeLike(req, updatedProfile, targetProfileId, "super_like", {
    intro: introResult.intro,
    isSuperLike: true,
  });
  if (targetProfile) logEvent(currentUserId, targetProfile.user, "SUPER_LIKE");

  res.status(200).json({
    message: isMatch
      ? "It's a Match! 🎉"
      : introResult.intro
        ? "Super Like & intro sent ⭐"
        : "Super Like sent ⭐",
    match: isMatch,
    introSent: Boolean(introResult.intro && !isMatch),
  });
};

/**
 * Pass a profile
 * - Adds targetProfileId to passes[]
 */
export const passProfile = async (req, res) => {
  const { targetProfileId } = req.body;
  const currentUserId = req.user.id;
  const currentProfile = await Profile.findOne({ user: currentUserId });

  if (!currentProfile) return res.status(404).json({ message: "Current profile not found" });

  if (currentProfile.passes.includes(targetProfileId)) {
    return res.status(200).json({ message: "Already passed this profile" });
  }

  currentProfile.passes.push(targetProfileId);
  currentProfile.lastSwipe = {
    targetProfile: targetProfileId,
    action: "pass",
    matched: false,
    swipedAt: new Date(),
  };
  await currentProfile.save();

  const targetProfile = await Profile.findById(targetProfileId).select("user");
  if (targetProfile) {
    logEvent(currentUserId, targetProfile.user, "PASS");
    await LikeIntro.deleteOne({ fromUser: targetProfile.user, toUser: currentUserId });
  }

  res.status(200).json({ message: "Profile passed successfully" });
};

/**
 * Rewind (undo) the logged-in user's most recent swipe.
 * - Available to all members
 * - Only the single most recent swipe can be undone
 * - If it had created a match, the match is broken on both sides
 */
export const rewindLastSwipe = async (req, res) => {
  const currentUserId = req.user.id;

  const entitlements = await getUserPlanEntitlements(currentUserId);
  if ((entitlements.perks.rewindsPerMonth || 0) <= 0) {
    return res.status(403).json({
      message: "Rewind is currently unavailable on your plan.",
    });
  }

  const currentProfile = await Profile.findOne({ user: currentUserId });
  if (!currentProfile) return res.status(404).json({ message: "Profile not found" });

  const lastSwipe = currentProfile.lastSwipe;
  if (!lastSwipe?.targetProfile) {
    return res.status(400).json({ message: "No recent swipe to rewind" });
  }

  const targetId = lastSwipe.targetProfile.toString();

  if (lastSwipe.action === "pass") {
    currentProfile.passes = currentProfile.passes.filter((id) => id.toString() !== targetId);
  } else if (lastSwipe.action === "like") {
    currentProfile.likes = currentProfile.likes.filter((id) => id.toString() !== targetId);
    currentProfile.superLikes = currentProfile.superLikes.filter((id) => id.toString() !== targetId);

    const targetProfile = await Profile.findById(targetId).select("user matches");
    if (targetProfile) {
      await LikeIntro.deleteOne({ fromUser: currentUserId, toUser: targetProfile.user });
      if (lastSwipe.matched) {
        targetProfile.matches = targetProfile.matches.filter(
          (id) => id.toString() !== currentProfile._id.toString()
        );
        await targetProfile.save();
        req.app.get("io")?.to(targetProfile.user.toString()).emit("unmatched", {
          byUserId: currentUserId,
        });
      }
    }
    if (lastSwipe.matched) {
      currentProfile.matches = currentProfile.matches.filter((id) => id.toString() !== targetId);
    }
  }

  currentProfile.lastSwipe = undefined;
  await currentProfile.save();

  res.status(200).json({ message: "Last swipe rewound", targetProfileId: targetId });
};
