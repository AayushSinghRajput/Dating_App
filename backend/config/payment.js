export const PREMIUM_PLAN_PRICE_NPR = Number(process.env.PREMIUM_PLAN_PRICE_NPR) || 500;
export const PREMIUM_DURATION_DAYS = 30;

// Must be reachable by the paying user's phone browser (LAN IP is fine for
// local dev).
export const BACKEND_PUBLIC_URL = process.env.BACKEND_PUBLIC_URL || "http://localhost:5000";

// Matches the "scheme" in frontend/app.json — used to redirect the user's
// in-app browser back into the app once payment is verified.
export const APP_DEEP_LINK_SCHEME = process.env.APP_DEEP_LINK_SCHEME || "datingapp";

export function getPremiumPlanPriceNpr() {
  if (process.env.NODE_ENV !== "production") {
    return 1;
  }
  return Number(process.env.PREMIUM_PLAN_PRICE_NPR) || 500;
}

export function getFonepayEnvConfig() {
  return {
    enabled: process.env.FONEPAY_ENABLED === "true",
    baseUrl: (process.env.FONEPAY_BASE_URL || "").replace(/\/+$/, ""),
    username: process.env.FONEPAY_USERNAME || "",
    password: process.env.FONEPAY_PASSWORD || "",
    terminalId: process.env.FONEPAY_TERMINAL_ID || "",
    paymentMode: process.env.FONEPAY_PAYMENT_MODE || "QR",
    pendingTimeoutMinutes: Math.max(1, Number(process.env.FONEPAY_PENDING_TIMEOUT_MINUTES) || 15),
    privateKey: process.env.FONEPAY_PRIVATE_KEY || "",
  };
}
