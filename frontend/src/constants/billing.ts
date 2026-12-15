// External web checkout flows must stay disabled in Google Play Store builds
// (`eas.json` production profile) to comply with Google Play's Payments Policy.
export const EXTERNAL_BILLING_ENABLED =
  process.env.EXPO_PUBLIC_ENABLE_EXTERNAL_BILLING === "true";
