export const PREMIUM_PLAN_PRICE_NPR = Number(process.env.PREMIUM_PLAN_PRICE_NPR) || 500;
export const PREMIUM_DURATION_DAYS = 30;

// Must be reachable by the paying user's phone browser (LAN IP is fine for
// local dev).
export const BACKEND_PUBLIC_URL = process.env.BACKEND_PUBLIC_URL || "http://localhost:5000";

// Matches the "scheme" in frontend/app.json — used to redirect the user's
// in-app browser back into the app once payment is verified.
export const APP_DEEP_LINK_SCHEME = process.env.APP_DEEP_LINK_SCHEME || "datingapp";
