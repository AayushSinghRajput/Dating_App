import test, { mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import axios from "axios";
import Transaction from "../models/transactionModel.js";
import User from "../models/userModel.js";

const { privateKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function setFonepayEnv() {
  process.env.FONEPAY_ENABLED = "true";
  process.env.FONEPAY_BASE_URL = "https://fonepay.test";
  process.env.FONEPAY_USERNAME = "merchant_user";
  process.env.FONEPAY_PASSWORD = "merchant_password";
  process.env.FONEPAY_TERMINAL_ID = "TERM-001";
  process.env.FONEPAY_PAYMENT_MODE = "QR";
  process.env.FONEPAY_PRIVATE_KEY = privateKey;
}

setFonepayEnv();

const {
  checkFonepayStatus,
  settleFonepaySuccess,
  verifyAndSyncFonepayTransaction,
  cancelFonepayTransaction,
} = await import("../services/fonepayService.js");

function makeAxiosResponse(config, status, data) {
  return { status, statusText: "OK", headers: {}, config, data };
}

function setupFonepayMock(t, statusPayload) {
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  let statusCallCount = 0;
  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-svc", expiresIn: 300 });
    }
    if (config.url?.endsWith("/thirdPartyDynamicQrGetStatus")) {
      statusCallCount += 1;
      const payload = typeof statusPayload === "function" ? statusPayload(statusCallCount) : statusPayload;
      if (payload instanceof Error) throw payload;
      return makeAxiosResponse(config, 200, payload);
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  return () => statusCallCount;
}

test("checkFonepayStatus rejects PRN, merchantCode, and amount mismatches", async (t) => {
  setFonepayEnv();
  const baseTx = {
    transactionUuid: "SLFP123",
    amount: 500,
    providerMeta: { prn: "SLFP123", terminalId: "TERM-001" },
  };

  // 1. PRN mismatch
  setupFonepayMock(t, {
    prn: "OTHER_PRN",
    merchantCode: "TERM-001",
    paymentStatus: "success",
    requestedAmount: 500,
    totalTransactionAmount: 500,
  });
  let res = await checkFonepayStatus(baseTx);
  assert.deepEqual(res, { outcome: "PENDING", reason: "prn_mismatch" });

  // 2. Merchant code mismatch
  setupFonepayMock(t, {
    prn: "SLFP123",
    merchantCode: "EVIL-TERM",
    paymentStatus: "success",
    requestedAmount: 500,
    totalTransactionAmount: 500,
  });
  res = await checkFonepayStatus(baseTx);
  assert.deepEqual(res, { outcome: "PENDING", reason: "merchant_mismatch" });

  // 3. Requested amount mismatch (underpayment attack)
  setupFonepayMock(t, {
    prn: "SLFP123",
    merchantCode: "TERM-001",
    paymentStatus: "success",
    requestedAmount: 1,
    totalTransactionAmount: 500,
  });
  res = await checkFonepayStatus(baseTx);
  assert.deepEqual(res, { outcome: "PENDING", reason: "amount_mismatch" });

  // 4. Total transaction amount mismatch
  setupFonepayMock(t, {
    prn: "SLFP123",
    merchantCode: "TERM-001",
    paymentStatus: "success",
    requestedAmount: 500,
    totalTransactionAmount: 499.99,
  });
  res = await checkFonepayStatus(baseTx);
  assert.deepEqual(res, { outcome: "PENDING", reason: "amount_mismatch" });

  // 5. Exact 2dp match succeeds
  setupFonepayMock(t, {
    prn: "SLFP123",
    merchantCode: "TERM-001",
    paymentStatus: "SUCCESS",
    requestedAmount: "500.00",
    totalTransactionAmount: 500,
    fonepayTraceId: 987654,
  });
  res = await checkFonepayStatus(baseTx);
  assert.deepEqual(res, { outcome: "SUCCESS", traceId: "987654" });
});

test("settleFonepaySuccess is atomic and idempotent across concurrent/retry calls", async (t) => {
  let dbStatus = "pending";
  let premiumGrants = 0;

  const findOneAndUpdateMock = mock.method(Transaction, "findOneAndUpdate", async (query, update) => {
    if (query.transactionUuid === "SLFP_RACE" && query.status.$in.includes(dbStatus)) {
      dbStatus = update.$set.status;
      return {
        transactionUuid: "SLFP_RACE",
        user: "user-1",
        status: dbStatus,
        providerRef: update.$set.providerRef,
      };
    }
    return null;
  });

  const findOneMock = mock.method(Transaction, "findOne", async () => ({
    transactionUuid: "SLFP_RACE",
    user: "user-1",
    status: dbStatus,
  }));

  const userFindByIdMock = mock.method(User, "findById", async () => ({
    _id: "user-1",
    isPremium: false,
    premiumExpiresAt: null,
    async save() {
      premiumGrants += 1;
    },
  }));

  t.after(() => {
    findOneAndUpdateMock.mock.restore();
    findOneMock.mock.restore();
    userFindByIdMock.mock.restore();
  });

  const [first, second] = await Promise.all([
    settleFonepaySuccess("SLFP_RACE", "TRACE-1"),
    settleFonepaySuccess("SLFP_RACE", "TRACE-1"),
  ]);

  assert.equal(first.settledNow, true);
  assert.equal(second.settledNow, false);
  assert.equal(premiumGrants, 1, "Premium must only be granted once");
});

test("verifyAndSyncFonepayTransaction short-circuits on completed/failed without calling Fonepay", async (t) => {
  setFonepayEnv();
  const getStatusCalls = setupFonepayMock(t, { paymentStatus: "success" });

  const completedRes = await verifyAndSyncFonepayTransaction({
    transactionUuid: "SLFP_DONE",
    status: "completed",
  });
  assert.equal(completedRes.status, "completed");
  assert.equal(completedRes.settledNow, false);

  const failedRes = await verifyAndSyncFonepayTransaction({
    transactionUuid: "SLFP_FAIL",
    status: "failed",
  });
  assert.equal(failedRes.status, "failed");
  assert.equal(failedRes.settledNow, false);
  assert.equal(getStatusCalls(), 0, "Should not call Fonepay for terminal states");
});

test("cancelFonepayTransaction settles instead of cancelling if Fonepay already succeeded, and sanitizes cancelReason", async (t) => {
  setFonepayEnv();

  // Case A: Already cancelled -> idempotent no-op
  const alreadyCancelled = await cancelFonepayTransaction({
    transactionUuid: "SLFP_C1",
    status: "cancelled",
  });
  assert.equal(alreadyCancelled.status, "cancelled");
  assert.equal(alreadyCancelled.settledNow, false);

  // Case B: Pending, but Fonepay reports SUCCESS -> must settle, not cancel
  setupFonepayMock(t, {
    prn: "SLFP_C2",
    merchantCode: "TERM-001",
    paymentStatus: "success",
    requestedAmount: 500,
    totalTransactionAmount: 500,
    fonepayTraceId: "TRACE-LATE",
  });

  const settleUpdateMock = mock.method(Transaction, "findOneAndUpdate", async (_q, update) => ({
    transactionUuid: "SLFP_C2",
    user: "user-2",
    status: update.$set.status,
  }));
  const userMock = mock.method(User, "findById", async () => ({
    _id: "user-2",
    isPremium: false,
    async save() {},
  }));
  t.after(() => {
    settleUpdateMock.mock.restore();
    userMock.mock.restore();
  });

  const settledInstead = await cancelFonepayTransaction(
    {
      transactionUuid: "SLFP_C2",
      amount: 500,
      status: "pending",
      providerMeta: { prn: "SLFP_C2", terminalId: "TERM-001" },
    },
    "user"
  );
  assert.equal(settledInstead.status, "completed");
  assert.equal(settledInstead.settledNow, true);
  settleUpdateMock.mock.restore();

  // Case C: Pending and Fonepay check throws network error -> still cancels with sanitized reason
  setupFonepayMock(t, new Error("Fonepay timeout"));
  let capturedReason = null;
  const cancelUpdateMock = mock.method(Transaction, "findOneAndUpdate", async (_q, update) => {
    capturedReason = update.$set.cancelReason;
    return {
      transactionUuid: "SLFP_C3",
      status: "cancelled",
      cancelReason: capturedReason,
    };
  });
  t.after(() => cancelUpdateMock.mock.restore());

  const cancelled = await cancelFonepayTransaction(
    { transactionUuid: "SLFP_C3", amount: 500, status: "pending" },
    "arbitrary_invalid_reason"
  );
  assert.equal(cancelled.status, "cancelled");
  assert.equal(capturedReason, "user");
});
