import { describe, it, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Profile from "../models/profileModel.js";
import Chat from "../models/chatModel.js";
import Message from "../models/messageModel.js";
import LikeIntro from "../models/likeIntroModel.js";
import Notification from "../models/notificationModel.js";
import User from "../models/userModel.js";
import Plan from "../models/planModel.js";
import PlanTier from "../models/planTierModel.js";
import Blocklist from "../models/blocklistModel.js";
import { DEFAULT_PLANS } from "../config/plans.js";
import { invalidateCache } from "../utils/cache.js";
import {
  areUsersMatched,
  canUsersCall,
  formatIntroMessageText,
} from "../utils/matchGate.js";
import { createOrGetChat } from "../controllers/chatController.js";
import { sendMessage } from "../controllers/messageController.js";
import { likeProfile } from "../controllers/swipeController.js";

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function mockUnifiedPlan() {
  mock.method(PlanTier, "countDocuments", async () => 1);
  mock.method(PlanTier, "updateOne", async () => ({ acknowledged: true }));
  mock.method(Plan, "find", () => ({
    select: () => ({
      lean: async () => [{ planId: "free", perks: DEFAULT_PLANS[0].perks, active: true }],
    }),
  }));
  mock.method(Plan, "updateMany", async () => ({ modifiedCount: 0 }));
  mock.method(Plan, "findOne", () => ({
    lean: async () => DEFAULT_PLANS[0],
  }));
}

describe("Hybrid Communication Gating", () => {
  afterEach(() => {
    mock.restoreAll();
    invalidateCache("plans:");
  });

  it("formats plain and prompt-quoted intro messages cleanly", () => {
    assert.equal(formatIntroMessageText("  Hey there!  "), "Hey there!");
    assert.equal(
      formatIntroMessageText("What's the third?", "Two truths and a lie", "I speak 3 languages"),
      '"Two truths and a lie"\n"I speak 3 languages"\n\nWhat\'s the third?'
    );
  });

  it("areUsersMatched returns false unless neither blocked and both profiles match each other", async () => {
    const userA = new mongoose.Types.ObjectId().toString();
    const userB = new mongoose.Types.ObjectId().toString();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();

    // Case 1: One-sided match -> false
    mock.method(Profile, "findOne", ({ user }) => {
      const uid = user.toString();
      const doc =
        uid === userA
          ? { _id: profileAId, blockedUsers: [], matches: [profileBId] }
          : { _id: profileBId, blockedUsers: [], matches: [] };
      return {
        select: () => {
          const chain = Promise.resolve(doc);
          chain.lean = async () => doc;
          return chain;
        },
      };
    });
    assert.equal(await areUsersMatched(userA, userB), false);

    // Case 2: Mutual match -> true
    mock.restoreAll();
    mock.method(Profile, "findOne", ({ user }) => {
      const uid = user.toString();
      const doc =
        uid === userA
          ? { _id: profileAId, blockedUsers: [], matches: [profileBId] }
          : { _id: profileBId, blockedUsers: [], matches: [profileAId] };
      return {
        select: () => {
          const chain = Promise.resolve(doc);
          chain.lean = async () => doc;
          return chain;
        },
      };
    });
    assert.equal(await areUsersMatched(userA, userB), true);
  });

  it("canUsersCall requires mutual match AND at least one message from both participants", async () => {
    const userA = new mongoose.Types.ObjectId().toString();
    const userB = new mongoose.Types.ObjectId().toString();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();
    const chatId = new mongoose.Types.ObjectId().toString();

    mock.method(Profile, "findOne", ({ user }) => {
      const uid = user.toString();
      const doc =
        uid === userA
          ? { _id: profileAId, blockedUsers: [], matches: [profileBId] }
          : { _id: profileBId, blockedUsers: [], matches: [profileAId] };
      return {
        select: () => {
          const chain = Promise.resolve(doc);
          chain.lean = async () => doc;
          return chain;
        },
      };
    });
    mock.method(Chat, "findById", () => ({
      select: () => ({
        lean: async () => ({ _id: chatId, participants: [userA, userB] }),
      }),
    }));

    // Only userA has sent a message so far -> blocked
    let senders = [userA];
    mock.method(Message, "distinct", async () => senders);
    const beforeReply = await canUsersCall(userA, userB, chatId);
    assert.equal(beforeReply.allowed, false);
    assert.match(beforeReply.reason, /at least one message/i);

    // Both userA and userB have sent a message -> allowed
    senders = [userA, userB];
    const afterReply = await canUsersCall(userA, userB, chatId);
    assert.equal(afterReply.allowed, true);
  });

  it("createOrGetChat rejects unmatched users with 403 matchRequired", async () => {
    const userA = new mongoose.Types.ObjectId().toString();
    const userB = new mongoose.Types.ObjectId().toString();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();

    mock.method(Profile, "findOne", ({ user }) => {
      const doc =
        user.toString() === userA
          ? { _id: profileAId, blockedUsers: [], matches: [] }
          : { _id: profileBId, blockedUsers: [], matches: [] };
      return {
        select: () => {
          const chain = Promise.resolve(doc);
          chain.lean = async () => doc;
          return chain;
        },
      };
    });

    const req = { user: { id: userA }, body: { receiverId: userB } };
    const res = createMockRes();
    await createOrGetChat(req, res);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.matchRequired, true);
  });

  it("sendMessage throws 403 matchRequired when participants are not mutually matched", async () => {
    const userA = new mongoose.Types.ObjectId().toString();
    const userB = new mongoose.Types.ObjectId().toString();
    const chatId = new mongoose.Types.ObjectId().toString();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();

    mock.method(Chat, "findById", async () => ({
      _id: chatId,
      participants: [userA, userB],
    }));
    mock.method(Profile, "findOne", ({ user }) => {
      const doc =
        user.toString() === userA
          ? { _id: profileAId, blockedUsers: [], matches: [] }
          : { _id: profileBId, blockedUsers: [], matches: [] };
      return {
        select: () => {
          const chain = Promise.resolve(doc);
          chain.lean = async () => doc;
          return chain;
        },
      };
    });

    const req = { user: { id: userA }, body: { chatId, text: "Hi!" } };
    const res = createMockRes();
    mock.method(Blocklist, "find", () => ({ lean: async () => [] }));
    await assert.rejects(() => sendMessage(req, res), (err) => {
      assert.equal(err.status, 403);
      assert.equal(err.matchRequired, true);
      return true;
    });
  });

  it("likeProfile stores LikeIntro before match and seeds it into Chat on mutual match", async () => {
    mockUnifiedPlan();
    mock.method(Blocklist, "find", () => ({ lean: async () => [] }));
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();

    // Test 1: Over-length intro rejected
    const longRes = createMockRes();
    await likeProfile(
      {
        user: { id: userA.toString() },
        body: { targetProfileId: profileBId.toString(), introMessage: "x".repeat(301) },
        app: { get: () => null },
      },
      longRes
    );
    assert.equal(longRes.statusCode, 400);

    // Test 2: Valid intro when not yet a match -> upserts LikeIntro
    const currentProfileDoc = {
      _id: profileAId,
      user: userA,
      likes: [],
      matches: [],
      likesUsedToday: 0,
      likesDate: new Date(),
      lastSwipe: {},
      isModified: () => false,
    };
    const targetProfileDoc = {
      _id: profileBId,
      user: userB,
      likes: [],
      matches: [],
      save: async () => {},
    };
    mock.method(Profile, "findOne", () => {
      const p = Promise.resolve(currentProfileDoc);
      p.select = () => Promise.resolve(currentProfileDoc);
      return p;
    });
    mock.method(Profile, "findOneAndUpdate", async () => ({
      ...currentProfileDoc,
      likes: [profileBId],
    }));
    mock.method(Profile, "findById", async () => targetProfileDoc);

    let savedIntro = null;
    mock.method(LikeIntro, "findOneAndUpdate", async (_filter, update) => {
      savedIntro = update.$set;
      return savedIntro;
    });
    mock.method(User, "findById", () => ({
      select: async () => ({ username: "UserA", notificationPreferences: {} }),
    }));
    mock.method(Notification, "create", async () => ({}));

    const res = createMockRes();
    await likeProfile(
      {
        user: { id: userA.toString() },
        body: {
          targetProfileId: profileBId.toString(),
          introMessage: "Love your travel photos!",
          prompt: { question: "Best trip?", answer: "Pokhara" },
        },
        app: { get: () => null },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.match, false);
    assert.equal(res.body.introSent, true);
    assert.equal(savedIntro.text, "Love your travel photos!");
    assert.equal(savedIntro.promptQuestion, "Best trip?");
  });

  it("seeds pending LikeIntro into Chat and deletes it when mutual match completes", async () => {
    mockUnifiedPlan();
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const profileAId = new mongoose.Types.ObjectId();
    const profileBId = new mongoose.Types.ObjectId();
    const chatId = new mongoose.Types.ObjectId();
    const introId = new mongoose.Types.ObjectId();

    const currentProfileDoc = {
      _id: profileBId,
      user: userB,
      likes: [],
      matches: [],
      likesUsedToday: 0,
      likesDate: new Date(),
      lastSwipe: {},
      isModified: () => false,
      save: async () => {},
    };
    const targetProfileDoc = {
      _id: profileAId,
      user: userA,
      likes: [profileBId], // userA already liked userB
      matches: [],
      save: async () => {},
    };

    mock.method(Profile, "findOne", () => {
      const p = Promise.resolve(currentProfileDoc);
      p.select = () => Promise.resolve(currentProfileDoc);
      return p;
    });
    mock.method(Profile, "findOneAndUpdate", async () => ({
      ...currentProfileDoc,
      likes: [profileAId],
      addToSet: undefined,
      matches: Object.assign([], {
        addToSet(id) {
          this.push(id);
        },
      }),
      save: async () => {},
    }));
    // Ensure targetProfileDoc.matches also supports Mongoose's addToSet
    targetProfileDoc.matches = Object.assign([], {
      addToSet(id) {
        this.push(id);
      },
    });
    mock.method(Profile, "findById", async () => targetProfileDoc);

    mock.method(LikeIntro, "find", () => ({
      sort: () => ({
        lean: async () => [
          {
            _id: introId,
            fromUser: userA,
            toUser: userB,
            text: "Hey, noticed you love hiking!",
            promptQuestion: "Weekend plans?",
            promptAnswer: "Trail running",
          },
        ],
      }),
    }));
    let deletedIds = null;
    mock.method(LikeIntro, "deleteMany", async (query) => {
      deletedIds = query._id.$in;
      return { deletedCount: 1 };
    });

    const chatDoc = {
      _id: chatId,
      participants: [userB, userA],
      save: async () => {},
    };
    mock.method(Chat, "findOne", async () => null);
    mock.method(Chat, "create", async () => chatDoc);

    const createdMessages = [];
    mock.method(Message, "create", async (payload) => {
      const msg = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...payload };
      createdMessages.push(msg);
      return msg;
    });
    mock.method(User, "findById", () => ({
      select: async () => ({ username: "User", notificationPreferences: {} }),
    }));
    mock.method(Notification, "create", async () => ({}));

    const res = createMockRes();
    await likeProfile(
      {
        user: { id: userB.toString() },
        body: { targetProfileId: profileAId.toString() },
        app: { get: () => null },
      },
      res
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.match, true);
    assert.equal(createdMessages.length, 1);
    assert.equal(createdMessages[0].sender.toString(), userA.toString());
    assert.match(createdMessages[0].text, /Hey, noticed you love hiking!/);
    assert.deepEqual(deletedIds, [introId]);
  });
});
