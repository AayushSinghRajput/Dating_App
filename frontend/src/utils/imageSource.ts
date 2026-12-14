import type { ImageSource } from "expo-image";

export const DEFAULT_AVATAR_SOURCE: ImageSource = require("@/assets/images/icon.png");

/**
 * Returns an expo-image compatible source for a remote URL, falling back to
 * the bundled app icon when the URL is missing or empty.
 */
export function getImageSource(uri?: string | null): ImageSource {
  if (typeof uri === "string" && uri.trim().length > 0) {
    return { uri };
  }
  return DEFAULT_AVATAR_SOURCE;
}
