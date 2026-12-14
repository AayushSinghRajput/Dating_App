import crypto from "crypto";
import jwt from "jsonwebtoken";

const ACCESS_TOKEN_TTL = process.env.JWT_ACCESS_TTL || "15m";
const REFRESH_TOKEN_TTL = process.env.JWT_REFRESH_TTL || "30d";

function getRefreshSecret() {
  return process.env.JWT_REFRESH_SECRET || `${process.env.JWT_SECRET}_refresh`;
}

// Generate short-lived access JWT
export const generateToken = (id, tokenVersion = 0) => {
  return jwt.sign({ id, tokenVersion, type: "access" }, process.env.JWT_SECRET, {
    algorithm: "HS256",
    expiresIn: ACCESS_TOKEN_TTL,
  });
};

// Generate rotating refresh JWT
export const generateRefreshToken = (id, tokenVersion = 0) => {
  return jwt.sign(
    { id, tokenVersion, type: "refresh", jti: crypto.randomUUID() },
    getRefreshSecret(),
    {
      algorithm: "HS256",
      expiresIn: REFRESH_TOKEN_TTL,
    }
  );
};

export const verifyRefreshToken = (token) => {
  return jwt.verify(token, getRefreshSecret(), { algorithms: ["HS256"] });
};

export const hashRefreshToken = (token) => {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
};
