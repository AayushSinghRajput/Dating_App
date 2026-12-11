import axios from "axios";
import crypto from "crypto";
import { getFonepayEnvConfig } from "../config/payment.js";

const API_PREFIX = "/api/merchant/third-party/v2";
const BANK_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const TOKEN_SAFETY_BUFFER_MS = 120 * 1000; // Refresh 120s before expiry
const BLOCKED_SCHEMES = new Set([
  "http",
  "https",
  "javascript",
  "data",
  "intent",
  "file",
  "vbscript",
  "about",
  "blob",
  "tel",
  "mailto",
  "sms",
]);

let cachedPrivateKey = null;
let cachedPrivateKeySource = null;
let warnedDisabled = false;

let tokenCache = {
  bearerToken: null,
  expiresAtMs: 0,
};
let loginInFlight = null;

let bankListCache = {
  banks: null,
  expiresAtMs: 0,
};

function normalizePemKey(rawKey) {
  const trimmed = String(rawKey || "").replace(/\\n/g, "\n").trim();
  if (!trimmed) return "";
  if (trimmed.includes("-----BEGIN")) {
    return trimmed;
  }
  const cleanBase64 = trimmed.replace(/\s+/g, "");
  const lines = cleanBase64.match(/.{1,64}/g) || [cleanBase64];
  return `-----BEGIN PRIVATE KEY-----\n${lines.join("\n")}\n-----END PRIVATE KEY-----`;
}

function loadPrivateKey(cfg) {
  const sourceKey = `env:${cfg.privateKey.length}`;
  if (cachedPrivateKey && cachedPrivateKeySource === sourceKey) {
    return cachedPrivateKey;
  }

  const pem = normalizePemKey(cfg.privateKey);
  if (!pem) return null;

  try {
    const keyObj = crypto.createPrivateKey(pem);
    cachedPrivateKey = keyObj;
    cachedPrivateKeySource = sourceKey;
    return keyObj;
  } catch (err) {
    console.warn(`[Fonepay] Invalid RSA private key: ${err.message}`);
    return null;
  }
}

export function getFonepayRuntimeState() {
  const cfg = getFonepayEnvConfig();
  if (!cfg.enabled) {
    return { active: false, reason: "FONEPAY_ENABLED is not true", cfg };
  }

  const missing = [];
  if (!cfg.baseUrl) missing.push("FONEPAY_BASE_URL");
  if (!cfg.username) missing.push("FONEPAY_USERNAME");
  if (!cfg.password) missing.push("FONEPAY_PASSWORD");
  if (!cfg.terminalId) missing.push("FONEPAY_TERMINAL_ID");
  if (!cfg.privateKey) {
    missing.push("FONEPAY_PRIVATE_KEY");
  }

  if (missing.length > 0) {
    if (!warnedDisabled) {
      warnedDisabled = true;
      console.warn(`[Fonepay] Disabled due to missing configuration: ${missing.join(", ")}`);
    }
    return { active: false, reason: `Missing config: ${missing.join(", ")}`, cfg };
  }

  const keyObj = loadPrivateKey(cfg);
  if (!keyObj) {
    if (!warnedDisabled) {
      warnedDisabled = true;
      console.warn("[Fonepay] Disabled because private key could not be loaded.");
    }
    return { active: false, reason: "Invalid private key", cfg };
  }

  return { active: true, reason: null, cfg, keyObj };
}

export function isFonepayAvailableForUser() {
  return getFonepayRuntimeState().active;
}

function signPayload(rawBody, keyObj) {
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(rawBody, "utf8");
  signer.end();
  return signer.sign(keyObj, "base64");
}

function normalizeBearerToken(rawToken) {
  const trimmed = String(rawToken || "").trim();
  if (!trimmed) return "";
  return trimmed.toLowerCase().startsWith("bearer ")
    ? `Bearer ${trimmed.slice(7).trim()}`
    : `Bearer ${trimmed}`;
}

async function performLogin(state) {
  const { cfg, keyObj } = state;
  const rawBody = JSON.stringify({
    username: cfg.username,
    password: cfg.password,
  });
  const signature = signPayload(rawBody, keyObj);
  const basicAuth = Buffer.from(`${cfg.username}:${cfg.password}`, "utf8").toString("base64");

  const res = await axios.post(`${cfg.baseUrl}${API_PREFIX}/login`, rawBody, {
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${basicAuth}`,
      signature,
    },
    transformRequest: [(data) => data],
    timeout: 15000,
  });

  const data = res.data || {};
  const bearerToken = normalizeBearerToken(data.accessToken || data.token);
  if (!bearerToken) {
    throw new Error("Fonepay login response did not include an accessToken");
  }

  const expiresInSec = Number(data.expiresIn) || 300;
  const ttlMs = Math.max(10_000, expiresInSec * 1000 - TOKEN_SAFETY_BUFFER_MS);
  tokenCache = {
    bearerToken,
    expiresAtMs: Date.now() + ttlMs,
  };

  return bearerToken;
}

async function getAccessToken(state, forceRefresh = false) {
  if (!forceRefresh && tokenCache.bearerToken && Date.now() < tokenCache.expiresAtMs) {
    return tokenCache.bearerToken;
  }

  if (!loginInFlight) {
    loginInFlight = performLogin(state).finally(() => {
      loginInFlight = null;
    });
  }

  return loginInFlight;
}

function dropTokenCache() {
  tokenCache = { bearerToken: null, expiresAtMs: 0 };
}

async function fonepayRequest({ method, path, body = null, headers = {} }) {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    throw new Error(`Fonepay is not available: ${state.reason}`);
  }

  const rawBody = method === "GET" || body === null ? "" : JSON.stringify(body);
  const signature = signPayload(rawBody, state.keyObj);
  const url = `${state.cfg.baseUrl}${API_PREFIX}${path}`;

  const execute = async (forceRefreshToken) => {
    const bearerToken = await getAccessToken(state, forceRefreshToken);
    return axios({
      method,
      url,
      data: method === "GET" ? undefined : rawBody,
      headers: {
        ...(method !== "GET" ? { "Content-Type": "application/json" } : {}),
        Authorization: bearerToken,
        signature,
        ...headers,
      },
      transformRequest: [(data) => data],
      timeout: 20000,
    });
  };

  try {
    const res = await execute(false);
    return res.data;
  } catch (err) {
    if (err?.response?.status === 401) {
      dropTokenCache();
      const retryRes = await execute(true);
      return retryRes.data;
    }
    throw err;
  }
}

function parseIntentScheme(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/\/+$/, "");
  const match = /^([a-z][a-z0-9+.-]*)(?::\/\/([^/?#]*))?/i.exec(trimmed);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  if (BLOCKED_SCHEMES.has(scheme)) return null;
  const host = match[2] || "";
  return {
    scheme,
    host,
    normalized: host ? `${scheme}://${host}` : scheme,
  };
}

function sanitizeBank(bank) {
  if (!bank || typeof bank !== "object") return null;
  const parsed = parseIntentScheme(bank.intentScheme || bank.scheme || "");
  if (!parsed) return null;

  const rawIcon = bank.bankIcon || bank.icon || bank.logoUrl;
  const iconUrl = typeof rawIcon === "string" && rawIcon.startsWith("https://")
    ? rawIcon
    : null;

  return {
    id: String(bank.id || bank.bankCode || bank.code || parsed.scheme),
    name: String(bank.name || bank.bankName || "Bank App"),
    intentScheme: parsed.normalized,
    packageName: typeof bank.packageName === "string" ? bank.packageName.trim() : undefined,
    icon: iconUrl,
  };
}

export async function getBanksList({ forceRefresh = false } = {}) {
  if (!forceRefresh && bankListCache.banks && Date.now() < bankListCache.expiresAtMs) {
    return bankListCache.banks;
  }

  const data = await fonepayRequest({
    method: "GET",
    path: "/banks/list",
    headers: { paymentMode: "INTENT" },
  });

  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.bankDetails)
      ? data.bankDetails
      : Array.isArray(data?.banks)
        ? data.banks
        : Array.isArray(data?.data)
          ? data.data
          : [];

  const sanitized = rawList.map(sanitizeBank).filter(Boolean);
  bankListCache = {
    banks: sanitized,
    expiresAtMs: Date.now() + BANK_CACHE_TTL_MS,
  };

  return sanitized;
}

export async function generateIntentQr({ amount, billId, referenceLabel }) {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    throw new Error(`Fonepay is not available: ${state.reason}`);
  }

  const payload = {
    amount: Number(Number(amount).toFixed(2)),
    billId: String(billId),
    terminalId: state.cfg.terminalId,
    paymentMode: state.cfg.paymentMode,
    referenceLabel: String(referenceLabel),
    qrType: "INTENT_QR",
  };

  const data = await fonepayRequest({
    method: "POST",
    path: "/generate-intent-qr",
    body: payload,
  });

  const qrMessage = data?.qrMessage || data?.qrString || "";
  if (!qrMessage) {
    throw new Error("Fonepay did not return a QR payload");
  }

  const rawWs = data?.thirdpartyQRWebSocketUrl || data?.websocketId || null;
  const websocketUrl =
    typeof rawWs === "string" && rawWs.startsWith("wss://") ? rawWs : null;

  return {
    qrMessage,
    qrString: data?.qrString || qrMessage,
    websocketUrl,
    prn: data?.prn ? String(data.prn) : String(referenceLabel),
    qrDisplayName: data?.qrDisplayName || "Soulmate",
    terminalId: state.cfg.terminalId,
  };
}

export async function getQrStatus({ referenceLabel }) {
  const state = getFonepayRuntimeState();
  if (!state.active) {
    throw new Error(`Fonepay is not available: ${state.reason}`);
  }

  return fonepayRequest({
    method: "POST",
    path: "/thirdPartyDynamicQrGetStatus",
    body: {
      terminalId: state.cfg.terminalId,
      referenceLabel: String(referenceLabel),
    },
  });
}
