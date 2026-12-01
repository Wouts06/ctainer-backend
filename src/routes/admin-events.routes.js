import express from "express";
import auth from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { getAdminEvents, getAdminEventDetail } from "../controllers/admin-events.controller.js";
import { previewBulkClear, runBulkClear } from "../controllers/bulk-clear.controller.js";

const router = express.Router();

router.get("/events", getAdminEvents);

/**
 * Full detail for one event — the Event Detail page. Guarded (unlike
 * the list route above) since it returns everything about an event,
 * names/photos included.
 */
router.get("/events/:id", auth, requireRole(["ADMIN", "OFFICE"]), getAdminEventDetail);

/**
 * Bulk clear old events — ADMIN only, plus a separate password checked
 * server-side (BULK_CLEAR_PASSWORD env var).
 */
router.post("/bulk-clear/preview", auth, requireRole(["ADMIN"]), previewBulkClear);
router.post("/bulk-clear", auth, requireRole(["ADMIN"]), runBulkClear);

export default router;