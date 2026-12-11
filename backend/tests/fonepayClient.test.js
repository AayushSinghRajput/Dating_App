import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import axios from "axios";

// Generate an ephemeral RSA keypair once for signing verification in tests
const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function setFonepayEnv(overrides = {}) {
  process.env.FONEPAY_ENABLED = "true";
  process.env.FONEPAY_BASE_URL = "https://fonepay.test";
  process.env.FONEPAY_USERNAME = "merchant_user";
  process.env.FONEPAY_PASSWORD = "merchant_password";
  process.env.FONEPAY_TERMINAL_ID = "TERM-001";
  process.env.FONEPAY_PAYMENT_MODE = "QR";
  process.env.FONEPAY_PRIVATE_KEY = privateKey;
  Object.assign(process.env, overrides);
}

setFonepayEnv();

const {
  getFonepayRuntimeState,
  getBanksList,
  generateIntentQr,
  getQrStatus,
} = await import("../services/fonepayClient.js");

function makeAxiosResponse(config, status, data) {
  return {
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: {},
    config,
    data,
  };
}

function makeAxiosError(config, status, data = {}) {
  const err = new Error(`Request failed with status code ${status}`);
  err.isAxiosError = true;
  err.response = makeAxiosResponse(config, status, data);
  return err;
}

test("getFonepayRuntimeState validates required config and RSA key", () => {
  setFonepayEnv();
  const ok = getFonepayRuntimeState();
  assert.equal(ok.active, true);
  assert.equal(ok.cfg.terminalId, "TERM-001");

  process.env.FONEPAY_ENABLED = "false";
  const disabled = getFonepayRuntimeState();
  assert.equal(disabled.active, false);

  setFonepayEnv();
});

test("fonepayClient signs requests with RSA-SHA256, deduplicates login, and retries once on 401", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  let loginCalls = 0;
  let statusCalls = 0;
  let tokenVersion = 1;

  axios.defaults.adapter = async (config) => {
    const url = config.url || "";
    const sig = config.headers?.signature || config.headers?.Signature;
    const rawBody = config.method?.toUpperCase() === "GET" ? "" : (config.data || "");

    // Verify RSA-SHA256 signature on every outgoing request
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(rawBody, "utf8");
    verifier.end();
    assert.equal(
      verifier.verify(publicKey, sig, "base64"),
      true,
      `Invalid RSA-SHA256 signature for ${url}`
    );

    if (url.endsWith("/login")) {
      loginCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return makeAxiosResponse(config, 200, {
        accessToken: `tok-v${tokenVersion}`,
        expiresIn: 300,
      });
    }

    if (url.endsWith("/thirdPartyDynamicQrGetStatus")) {
      statusCalls += 1;
      const auth = config.headers?.Authorization || config.headers?.authorization;
      if (auth === "Bearer tok-v1") {
        // Simulate expired token -> client must drop cache, re-login, and retry once
        tokenVersion = 2;
        throw makeAxiosError(config, 401, { message: "Token expired" });
      }
      assert.equal(auth, "Bearer tok-v2");
      return makeAxiosResponse(config, 200, {
        prn: "SLFP_TEST_1",
        merchantCode: "TERM-001",
        paymentStatus: "success",
      });
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  // Trigger two concurrent calls while no token is cached:
  // Both share the same loginInFlight, then statusCalls=1 gets 401 and refreshes to tok-v2.
  const [res1, res2] = await Promise.all([
    getQrStatus({ referenceLabel: "SLFP_TEST_1" }),
    getQrStatus({ referenceLabel: "SLFP_TEST_1" }),
  ]);

  assert.equal(res1.paymentStatus, "success");
  assert.equal(res2.paymentStatus, "success");
  // Initial shared login + 1 refresh login after 401
  assert.ok(loginCalls <= 3, `Expected deduplicated login calls, got ${loginCalls}`);
});

test("getBanksList sanitizes dangerous intent schemes and non-https icons", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-banks", expiresIn: 300 });
    }
    if (config.url?.endsWith("/banks/list")) {
      return makeAxiosResponse(config, 200, {
        bankDetails: [
          {
            id: "1",
            name: "Safe Bank",
            intentScheme: "safebank://pay",
            bankIcon: "https://cdn.example.com/safe.png",
          },
          {
            id: "2",
            name: "XSS Bank",
            intentScheme: "javascript:alert(1)",
            bankIcon: "https://cdn.example.com/xss.png",
          },
          {
            id: "3",
            name: "HTTP Phish Bank",
            intentScheme: "https://evil.example.com",
            bankIcon: "http://insecure.example.com/icon.png",
          },
          {
            id: "4",
            name: "Intent Redirect Bank",
            intentScheme: "intent://scan/#Intent",
            bankIcon: "https://cdn.example.com/intent.png",
          },
          {
            id: "5",
            name: "Insecure Icon Bank",
            intentScheme: "mybank://open",
            bankIcon: "http://cdn.example.com/insecure.png",
          },
        ],
      });
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const banks = await getBanksList({ forceRefresh: true });
  assert.equal(banks.length, 2);
  assert.equal(banks[0].id, "1");
  assert.equal(banks[0].intentScheme, "safebank://pay");
  assert.equal(banks[0].icon, "https://cdn.example.com/safe.png");

  assert.equal(banks[1].id, "5");
  assert.equal(banks[1].intentScheme, "mybank://open");
  assert.equal(banks[1].icon, null);
});

test("generateIntentQr enforces wss:// websocket URLs and rejects missing QR payload", async (t) => {
  setFonepayEnv();
  const origAdapter = axios.defaults.adapter;
  t.after(() => {
    axios.defaults.adapter = origAdapter;
  });

  let mode = "insecure_ws";
  axios.defaults.adapter = async (config) => {
    if (config.url?.endsWith("/login")) {
      return makeAxiosResponse(config, 200, { accessToken: "tok-qr", expiresIn: 300 });
    }
    if (config.url?.endsWith("/generate-intent-qr")) {
      if (mode === "insecure_ws") {
        return makeAxiosResponse(config, 200, {
          qrMessage: "QR_DATA_123",
          thirdpartyQRWebSocketUrl: "ws://insecure.fonepay.test/ws",
          prn: "PRN-123",
        });
      }
      if (mode === "secure_ws") {
        return makeAxiosResponse(config, 200, {
          qrMessage: "QR_DATA_456",
          thirdpartyQRWebSocketUrl: "wss://secure.fonepay.test/ws",
          prn: "PRN-456",
        });
      }
      return makeAxiosResponse(config, 200, {});
    }
    throw new Error(`Unexpected URL: ${config.url}`);
  };

  const qr1 = await generateIntentQr({ amount: 500, billId: "B1", referenceLabel: "R1" });
  assert.equal(qr1.websocketUrl, null);
  assert.equal(qr1.prn, "PRN-123");

  mode = "secure_ws";
  const qr2 = await generateIntentQr({ amount: 500, billId: "B2", referenceLabel: "R2" });
  assert.equal(qr2.websocketUrl, "wss://secure.fonepay.test/ws");

  mode = "missing_qr";
  await assert.rejects(
    () => generateIntentQr({ amount: 500, billId: "B3", referenceLabel: "R3" }),
    /did not return a QR payload/
  );
});
