import express from "express";
import { getClientConfig } from "../controllers/adminConfigController.js";
import { getActivePlans } from "../controllers/adminPlanController.js";
import { getClientFeatureFlags } from "../controllers/adminFeatureFlagController.js";
import { getActiveAnnouncements } from "../controllers/adminAnnouncementController.js";

const router = express.Router();

// App Limits, Discovery Radius, & Maintenance Status
router.get("/client", getClientConfig);

// Active In-App Announcements & Banners
router.get("/announcements/active", getActiveAnnouncements);

// Client Feature Flags & Rollout Toggles
router.get("/flags/client", getClientFeatureFlags);

// Active Unified Plan Configuration
router.get("/plans/active", getActivePlans);
router.get("/active", getActivePlans);

export default router;
