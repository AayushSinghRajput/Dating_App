import mongoose from "mongoose";
import Profile from "../models/profileModel.js";
import Chat from "../models/chatModel.js";
import Message from "../models/messageModel.js";
import LikeIntro from "../models/likeIntroModel.js";
import { isBlockedEitherWay } from "./block.js";

const CALL_UNLOCK_MESSAGE_TYPES = ["text", "audio", "image", "video"];

/**
 * True only when neither user has blocked the other AND both users appear
 * in each other's `matches` array.
 */
export async function areUsersMatched(userIdA, userIdB) {
  if (!userIdA || !userIdB) return false;
  const aStr = userIdA.toString();
  const bStr = userIdB.toString();
  if (aStr === bStr) return false;
  if (!mongoose.Types.ObjectId.isValid(aStr) || !mongoose.Types.ObjectId.isValid(bStr)) {
    return false;
  }

  if (await isBlockedEitherWay(aStr, bStr)) return false;

  const [profileA, profileB] = await Promise.all([
    Profile.findOne({ user: aStr }).select("_id matches").lean(),
    Profile.findOne({ user: bStr }).select("_id matches").lean(),
  ]);

  if (!profileA || !profileB) return false;

  const aId = profileA._id.toString();
  const bId = profileB._id.toString();
  const aMatchesB = (profileA.matches || []).some((id) => id.toString() === bId);
  const bMatchesA = (profileB.matches || []).some((id) => id.toString() === aId);

  return aMatchesB && bMatchesA;
}

/**
 * Audio/video calling requires BOTH:
 * 1. An active mutual match (and no block)
 * 2. Both participants have sent at least one real message in the chat
 */
export async function canUsersCall(userIdA, userIdB, chatId) {
  const matched = await areUsersMatched(userIdA, userIdB);
  if (!matched) {
    return {
      allowed: false,
      reason: "You can only call users you've matched with.",
    };
  }

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId.toString())) {
    return {
      allowed: false,
      reason: "A valid match conversation is required to place a call.",
    };
  }

  const chat = await Chat.findById(chatId).select("participants").lean();
  if (!chat) {
    return { allowed: false, reason: "Conversation not found." };
  }

  const aStr = userIdA.toString();
  const bStr = userIdB.toString();
  const participantSet = new Set((chat.participants || []).map((p) => p.toString()));
  if (!participantSet.has(aStr) || !participantSet.has(bStr)) {
    return { allowed: false, reason: "You are not a participant in this chat." };
  }

  const distinctSenders = await Message.distinct("sender", {
    chat: chatId,
    type: { $in: CALL_UNLOCK_MESSAGE_TYPES },
    deleted: { $ne: true },
  });
  const senderSet = new Set(distinctSenders.map((id) => id.toString()));

  if (!senderSet.has(aStr) || !senderSet.has(bStr)) {
    return {
      allowed: false,
      reason: "Exchange at least one message each to unlock audio & video calls.",
    };
  }

  return { allowed: true, reason: null };
}

export function formatIntroMessageText(text, promptQuestion, promptAnswer) {
  const cleanText = String(text || "").trim();
  if (promptQuestion && promptAnswer) {
    return `"${promptQuestion}"\n"${promptAnswer}"\n\n${cleanText}`;
  }
  return cleanText;
}

/**
 * When a mutual match occurs, creates/fetches the Chat and seeds any pending
 * LikeIntro (plus an optional inline intro from the user completing the match)
 * as the opening Message(s) in that chat.
 */
export async function seedIntrosOnMatch({
  io,
  userAId,
  userBId,
  inlineIntro = null,
}) {
  const aStr = userAId.toString();
  const bStr = userBId.toString();

  const pendingIntros = await LikeIntro.find({
    $or: [
      { fromUser: aStr, toUser: bStr },
      { fromUser: bStr, toUser: aStr },
    ],
  })
    .sort({ createdAt: 1 })
    .lean();

  const itemsToSeed = pendingIntros.map((intro) => ({
    senderId: intro.fromUser,
    text: formatIntroMessageText(intro.text, intro.promptQuestion, intro.promptAnswer),
  }));

  if (inlineIntro?.text) {
    itemsToSeed.push({
      senderId: inlineIntro.senderId,
      text: formatIntroMessageText(
        inlineIntro.text,
        inlineIntro.promptQuestion,
        inlineIntro.promptAnswer
      ),
    });
  }

  if (pendingIntros.length > 0) {
    await LikeIntro.deleteMany({
      _id: { $in: pendingIntros.map((i) => i._id) },
    });
  }

  if (itemsToSeed.length === 0) return null;

  let chat = await Chat.findOne({ participants: { $all: [aStr, bStr] } });
  if (!chat) {
    chat = await Chat.create({ participants: [aStr, bStr] });
  }

  let lastMsg = null;
  for (const item of itemsToSeed) {
    const msg = await Message.create({
      chat: chat._id,
      sender: item.senderId,
      type: "text",
      text: item.text,
    });
    lastMsg = msg;
    io?.to(chat._id.toString()).emit("newMessage", {
      _id: msg._id,
      chat: chat._id,
      text: msg.text,
      type: "text",
      createdAt: msg.createdAt,
      sender: { _id: item.senderId },
    });
  }

  if (lastMsg) {
    chat.lastMessage = lastMsg._id;
    chat.lastMessageTime = lastMsg.createdAt;
    await chat.save();
  }

  return chat;
}

export async function deleteIntrosBetween(userIdA, userIdB) {
  if (!userIdA || !userIdB) return;
  await LikeIntro.deleteMany({
    $or: [
      { fromUser: userIdA, toUser: userIdB },
      { fromUser: userIdB, toUser: userIdA },
    ],
  });
}
