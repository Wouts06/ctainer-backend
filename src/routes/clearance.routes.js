import express from "express";
import auth from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import upload from "../middleware/upload.middleware.js";
import {
  getAvailableClearanceEvents,
  createClearanceEvent,
  lookupLoadSheetWaybills,
  getLoadSheetDeliveries,
  addEventNote,
  addEventPhoto,
  deleteEventPhoto
} from "../controllers/clearance.controller.js";

const router = express.Router();

/**
 * Driver: available clearance events
 * GET /clearance/available?agentId=xxx
 */
router.get(
  "/available",
  auth,
  requireRole(["DRIVER"]),
  getAvailableClearanceEvents
);

/**
 * Look up Load Sheet numbers against CourierMate's Mobile API, returning
 * each load sheet's MAWB number + pieces, plus a deduplicated MAWB list.
 * POST /clearance/loadsheet-lookup  { loadSheetNumbers: string[] }
 */
router.post(
  "/loadsheet-lookup",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  lookupLoadSheetWaybills
);

/**
 * Look up the deliveries tied to one or more Load Sheet numbers, for the
 * driver to scan against during a partial clearance.
 * POST /clearance/loadsheet-deliveries  { loadSheetNumbers: string[] }
 */
router.post(
  "/loadsheet-deliveries",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  getLoadSheetDeliveries
);

/**
 * Create a clearance event. Accepts a plain JSON body as before, or
 * multipart/form-data (field "photos", up to 10) when the driver attaches
 * photos (manual waybill, pallets) at creation time — since the lodging
 * driver never sees the event again once it's submitted to the
 * receiving branch. When multipart, non-file fields (waybills,
 * manifestNumbers) arrive as JSON strings and are parsed in the
 * controller. Multer ignores non-multipart requests, so plain JSON
 * creates are unaffected.
 */
router.post(
  "/",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  upload.array("photos", 10),
  createClearanceEvent
);

/**
 * Add a timestamped, attributed note to an event (Events + Exceptions views).
 * POST /clearance/:eventId/notes  { note: string }
 */
router.post(
  "/:eventId/notes",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  addEventNote
);

/**
 * Attach a photo to an event (manual waybill, pallets handed over).
 * POST /clearance/:eventId/photos  multipart/form-data, field "photo"
 */
router.post(
  "/:eventId/photos",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  upload.single("photo"),
  addEventPhoto
);

router.delete(
  "/:eventId/photos/:photoId",
  auth,
  requireRole(["ADMIN", "OFFICE", "DRIVER"]),
  deleteEventPhoto
);

export default router;
