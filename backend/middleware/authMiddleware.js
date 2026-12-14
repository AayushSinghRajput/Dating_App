import jwt from "jsonwebtoken";
import User from "../models/userModel.js";
import { checkDeviceBlacklist } from "../utils/deviceCheck.js";
import { getOrFetch, invalidateCache } from "../utils/cache.js";

const AUTH_USER_TTL_MS = 20 * 1000;

export function invalidateAuthUserCache(userId) {
  if (!userId) return;
  invalidateCache(`auth:user:${String(userId)}`);
}

export const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith("Bearer")
  ) {
    try {
      token = req.headers.authorization.split(" ")[1];
      const decoded = jwt.verify(token, process.env.JWT_SECRET, {
        algorithms: ["HS256"],
      });
      if (decoded.type === "refresh") {
        return res.status(401).json({ message: "Not authorized, invalid token type" });
      }
      req.user = await getOrFetch(
        `auth:user:${decoded.id}`,
        () => User.findById(decoded.id).select("-password"),
        { ttlMs: AUTH_USER_TTL_MS }
      );
      if (!req.user) {
        return res.status(401).json({ message: "Not authorized, user not found" });
      }
      if ((req.user.tokenVersion ?? 0) !== (decoded.tokenVersion ?? 0)) {
        return res.status(401).json({ message: "Session expired, please log in again" });
      }
      if (req.user.banned) {
        return res.status(403).json({ message: "Your account has been suspended.", banned: true });
      }
      if (req.user.frozen) {
        return res.status(403).json({
          message: req.user.frozenReason || "Your account has been temporarily frozen by an administrator.",
          frozen: true,
        });
      }

      // Enforce device & network bans
      const blacklisted = await checkDeviceBlacklist(req);
      if (blacklisted) {
        return res.status(403).json({
          message: `Access denied. This device has been suspended (${blacklisted.reason || "Policy violation"}).`,
          banned: true,
        });
      }

      next();
    } catch (error) {
        console.log("Middleware Error:",error);
      res.status(401).json({ message: "Not authorized, token failed" });
    }
  }

  if (!token) {
    res.status(401).json({ message: "Not authorized, no token" });
  }
};
