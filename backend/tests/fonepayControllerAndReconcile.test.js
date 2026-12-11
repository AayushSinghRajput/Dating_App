import test, { mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import axios from "axios";
import Transaction from "../models/transactionModel.js";
import User from "../models/userModel.js";
import { protect } from "../middleware/authMiddleware.js";
import {
  initiateFonepayPayment,
  verifyFonepayPayment,
  cancelFonepayPayment,
} from "../controllers/fonepayController.js";
import { getTransactionStatus } from "../controllers/transactionController.js";
import {
  reconcilePendingFonepayTransactions,
  reconcileLateFonepayTransactions,
} from "../jobs/fonepayReconcile.js";

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function setFonepayEnv() {
  process.env.NODE_ENV = "test";
  process.env.FONEPAY_ENABLED = "true";
  process.env.FONEPAY_BASE_URL = "https://fonepay.test";
  process.env.FONEPAY_USERNAME = "merchant_user";
  process.env.FONEPAY_PASSWORD = "merchant_password";
  process.env.FONEPAY_TERMINAL_ID = "TERM-001";
  process.env.FONEPAY_PAYMENT_MODE = "QR";
  process.env.FONEPAY_PRIVATE_KEY = privateKey;
}

setFonepayEnv();

function createRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.body = data;
      return this;
    },
  };
}

function makeAxiosResponse(config, status, data) {
  return { status, statusText: "OK", headers: {}, config, data };
}

test("protect middleware rejects unauthenticated payment requests with 401", async () => {
  const req = { headers: {} };
  const res = createRes();
  let nextCalled = false;

  await protect(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test("initiateFonepayPayment enforces server-side price, validates plan, and honors Idempotency-Key", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  let qrGenerateCalls = 0;
  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-ctrl", expiresIn: 300 });
    }
    if (config.url?.endsWith("/generate-intent-qr")) {
      qrGenerateCalls += 1;
      return makeAxiosResponse(config, 200, {
        qrMessage: "QR_MSG_1",
        qrString: "QR_STR_1",
        thirdpartyQRWebSocketUrl: "wss://ws.fonepay.test/1",
        prn: "PRN-1",
      });
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const store = new Map();
  const findOneMock = mock.method(Transaction, "findOne", async (query) => {
    for (const tx of store.values()) {
      if (
        tx.user === query.user &&
        tx.provider === query.provider &&
        tx.idempotencyKey === query.idempotencyKey
      ) {
        return tx;
      }
    }
    return null;
  });

  const createMock = mock.method(Transaction, "create", async (doc) => {
    const tx = {
      ...doc,
      async save() {
        store.set(this.transactionUuid, this);
        return this;
      },
    };
    store.set(tx.transactionUuid, tx);
    return tx;
  });

  t.after(() => {
    findOneMock.mock.restore();
    createMock.mock.restore();
  });

  // 1. Invalid plan rejected
  const badRes = createRes();
  await initiateFonepayPayment(
    { user: { id: "u1" }, body: { plan: "free_forever", amount: 0 }, headers: {} },
    badRes
  );
  assert.equal(badRes.statusCode, 400);

  // 2. First call with Idempotency-Key creates transaction (201) and ignores client amount=0
  const req1 = {
    user: { id: "u1" },
    body: { plan: "premium_monthly", amount: 0 },
    headers: { "idempotency-key": "idem-key-123" },
  };
  const res1 = createRes();
  await initiateFonepayPayment(req1, res1);
  assert.equal(res1.statusCode, 201);
  assert.equal(res1.body.amount, 1); // Non-prod server-side price, never 0
  assert.equal(qrGenerateCalls, 1);

  // 3. Retry with same Idempotency-Key returns 200 with same transactionUuid and NO second QR call
  const res2 = createRes();
  await initiateFonepayPayment(req1, res2);
  assert.equal(res2.statusCode, 200);
  assert.equal(res2.body.transactionUuid, res1.body.transactionUuid);
  assert.equal(qrGenerateCalls, 1, "Idempotent retry must not generate a second QR");
});

test("verify, cancel, and status endpoints prevent IDOR across users", async (t) => {
  const findOneMock = mock.method(Transaction, "findOne", async (query) => {
    // Verify that every lookup strictly scopes by req.user.id
    assert.equal(query.user, "attacker-user");
    return null;
  });
  t.after(() => findOneMock.mock.restore());

  for (const handler of [verifyFonepayPayment, cancelFonepayPayment, getTransactionStatus]) {
    const res = createRes();
    await handler(
      { user: { id: "attacker-user" }, params: { transactionUuid: "SLFP_VICTIM" }, body: {} },
      res
    );
    assert.equal(res.statusCode, 404);
  }
});

test("reconcilePendingFonepayTransactions settles paid transactions before expiring and expires unpaid ones", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-rec", expiresIn: 300 });
    }
    if (config.url?.endsWith("/thirdPartyDynamicQrGetStatus")) {
      const body = JSON.parse(config.data);
      if (body.referenceLabel === "SLFP_PAID_BEFORE_EXPIRE") {
        return makeAxiosResponse(config, 200, {
          prn: "SLFP_PAID_BEFORE_EXPIRE",
          merchantCode: "TERM-001",
          paymentStatus: "success",
          requestedAmount: 1,
          totalTransactionAmount: 1,
          fonepayTraceId: "TRACE-REC-1",
        });
      }
      return makeAxiosResponse(config, 200, {
        prn: body.referenceLabel,
        merchantCode: "TERM-001",
        paymentStatus: "pending",
      });
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const past = new Date(Date.now() - 60_000);
  const future = new Date(Date.now() + 600_000);
  const txs = [
    {
      _id: "id-1",
      transactionUuid: "SLFP_PAID_BEFORE_EXPIRE",
      user: "u-rec-1",
      amount: 1,
      status: "pending",
      expiresAt: past,
      providerMeta: { prn: "SLFP_PAID_BEFORE_EXPIRE", terminalId: "TERM-001" },
    },
    {
      _id: "id-2",
      transactionUuid: "SLFP_EXPIRED_UNPAID",
      user: "u-rec-2",
      amount: 1,
      status: "pending",
      expiresAt: past,
      providerMeta: { prn: "SLFP_EXPIRED_UNPAID", terminalId: "TERM-001" },
    },
    {
      _id: "id-3",
      transactionUuid: "SLFP_STILL_VALID",
      user: "u-rec-3",
      amount: 1,
      status: "pending",
      expiresAt: future,
      providerMeta: { prn: "SLFP_STILL_VALID", terminalId: "TERM-001" },
    },
  ];

  const findMock = mock.method(Transaction, "find", () => ({
    sort: () => ({
      limit: async () => txs,
    }),
  }));

  const statusUpdates = [];
  const updateMock = mock.method(Transaction, "findOneAndUpdate", async (query, update) => {
    statusUpdates.push({ query, status: update.$set.status });
    return {
      transactionUuid: query.transactionUuid || "SLFP_EXPIRED_UNPAID",
      user: "u-rec-1",
      status: update.$set.status,
    };
  });

  let premiumGrantedUsers = 0;
  const userMock = mock.method(User, "findById", async () => ({
    _id: "u-rec-1",
    isPremium: false,
    async save() {
      premiumGrantedUsers += 1;
    },
  }));

  t.after(() => {
    findMock.mock.restore();
    updateMock.mock.restore();
    userMock.mock.restore();
  });

  await reconcilePendingFonepayTransactions();

  assert.equal(premiumGrantedUsers, 1);
  assert.equal(statusUpdates.length, 2);
  assert.equal(statusUpdates[0].status, "completed");
  assert.equal(statusUpdates[1].query._id, "id-2");
  assert.equal(statusUpdates[1].status, "expired");
});

test("reconcileLateFonepayTransactions recovers late-success expired/cancelled transactions", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-late", expiresIn: 300 });
    }
    if (config.url?.endsWith("/thirdPartyDynamicQrGetStatus")) {
      return makeAxiosResponse(config, 200, {
        prn: "SLFP_LATE_WIN",
        merchantCode: "TERM-001",
        paymentStatus: "success",
        requestedAmount: 1,
        totalTransactionAmount: 1,
        fonepayTraceId: "TRACE-LATE-WIN",
      });
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const findMock = mock.method(Transaction, "find", () => ({
    sort: () => ({
      limit: async () => [
        {
          _id: "id-late",
          transactionUuid: "SLFP_LATE_WIN",
          user: "u-late",
          amount: 1,
          status: "expired",
          providerMeta: { prn: "SLFP_LATE_WIN", terminalId: "TERM-001" },
        },
      ],
    }),
  }));

  let settledQuery = null;
  const updateMock = mock.method(Transaction, "findOneAndUpdate", async (query, update) => {
    settledQuery = query;
    return {
      transactionUuid: "SLFP_LATE_WIN",
      user: "u-late",
      status: update.$set.status,
    };
  });

  let latePremiumGranted = 0;
  const userMock = mock.method(User, "findById", async () => ({
    _id: "u-late",
    isPremium: false,
    async save() {
      latePremiumGranted += 1;
    },
  }));

  t.after(() => {
    findMock.mock.restore();
    updateMock.mock.restore();
    userMock.mock.restore();
  });

  await reconcileLateFonepayTransactions();

  assert.deepEqual(settledQuery.status.$in, ["pending", "expired", "cancelled"]);
  assert.equal(latePremiumGranted, 1);
});
