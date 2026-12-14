import express from "express";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import morgan from "morgan";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import mongoose from "mongoose";
import { Server } from "socket.io";
import setupSocket from "./utils/socket.js";
import connectDB from "./config/db.js";
import { validateEnv } from "./config/env.js";
import { sanitizeBody } from "./middleware/sanitize.js";
import { apiLimiter, authLimiter } from "./middleware/rateLimiters.js";
import { errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/authRoutes.js";
import profileRoutes from "./routes/profileRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import matchRoutes from "./routes/matchRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import safetyRoutes from "./routes/safetyRoutes.js";
import referralRoutes from "./routes/referralRoutes.js";
import premiumRoutes from "./routes/premiumRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import callRoutes from "./routes/callRoutes.js";
import legalRoutes from "./routes/legalRoutes.js";
import configRoutes from "./routes/configRoutes.js";
import AppConfig from "./models/appConfigModel.js";
import { startSubscriptionExpiryJob } from "./jobs/subscriptionExpiry.js";

dotenv.config();
validateEnv();
connectDB();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

if (process.env.TRUST_PROXY === "true") {
  app.set("trust proxy", 1);
}

// Security & performance middleware
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        // Default img-src ('self' data:) blocks every user photo — they're
        // all hosted on Cloudinary (see config/cloudinary.js), not served
        // from this origin. Scoped to that one host rather than loosening
        // to a blanket `https:`.
        "img-src": ["'self'", "data:", "https://res.cloudinary.com"],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
      },
    },
  }),
);
app.use(compression());
const isAllowedOrigin = (origin) => {
  if (!origin) return true;
  const allowed = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean)
    : ["http://localhost:3000", "http://localhost:8081", "http://localhost:5000"];
  if (allowed.includes("*") || allowed.includes(origin)) {
    return true;
  }
  return process.env.NODE_ENV !== "production";
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true,
  }),
);
app.use(express.json({ limit: "512kb" }));
app.use(sanitizeBody);
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

app.use("/api", apiLimiter);
app.use("/api/auth", authLimiter);

// In-memory cache for maintenance mode with a 10s TTL
let maintenanceCache = { active: false, notice: "", expires: 0 };
app.use(async (req, res, next) => {
  // Bypass maintenance check for admin management, public config, legal routes, and static assets
  if (
    req.path.startsWith("/api/admin") ||
    req.path.startsWith("/api/config") ||
    req.path.startsWith("/api/announcements") ||
    req.path.startsWith("/api/flags") ||
    req.path.startsWith("/api/legal") ||
    req.path.startsWith("/health") ||
    !req.path.startsWith("/api")
  ) {
    return next();
  }

  const now = Date.now();
  if (maintenanceCache.expires < now) {
    try {
      const config = await AppConfig.findOne({ key: "global_dating_config" })
        .select("maintenanceMode maintenanceNotice")
        .lean();
      maintenanceCache = {
        active: Boolean(config?.maintenanceMode),
        notice: config?.maintenanceNotice || "We are currently performing scheduled system maintenance. Soulmate will be back online shortly.",
        expires: now + 10000,
      };
    } catch {
      maintenanceCache.expires = now + 10000;
    }
  }

  if (maintenanceCache.active) {
    return res.status(503).json({
      message: maintenanceCache.notice,
      maintenance: true,
    });
  }

  next();
});

//HTTP server + socket.io
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  },
});
app.set("io", io);
setupSocket(io);

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/chats", chatRoutes);
app.use("/api/match", matchRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/safety", safetyRoutes);
app.use("/api/referrals", referralRoutes);
app.use("/api/premium", premiumRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/calls", callRoutes);
app.use("/api/config", configRoutes);
app.use("/api/plans", configRoutes);
app.use("/api/flags", configRoutes);
app.use("/api/coupons", configRoutes);
app.use("/api/announcements", configRoutes);
app.use("/", legalRoutes);

app.get("/", (req, res) => {
  res.send("Backend is running...");
});

app.get("/health", (req, res) => {
  const states = ["disconnected", "connected", "connecting", "disconnecting"];
  const dbState = mongoose.connection.readyState;
  res.status(dbState === 1 ? 200 : 503).json({
    status: dbState === 1 ? "ok" : "degraded",
    db: states[dbState] || "unknown",
    uptime: process.uptime(),
  });
});

// Without this, Express's default handler renders an HTML page for uncaught
// errors (e.g. from multer/Cloudinary middleware that runs before a route's
// own try/catch), which breaks clients expecting JSON.
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
  startSubscriptionExpiryJob();
});

function gracefulShutdown(signal) {
  console.log(`${signal} received: shutting down gracefully`);
  server.close(async () => {
    await mongoose.connection.close();
    console.log("HTTP server and MongoDB connection closed.");
    process.exit(0);
  });
  setTimeout(() => {
    console.error("Forced shutdown after 10s timeout");
    process.exit(1);
  }, 10000).unref();
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
