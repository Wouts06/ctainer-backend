import prisma from "../prisma.js";
import { z } from "zod";
import { addDays, addHours, startOfDay } from "date-fns";
import { createClearanceSchema, loadSheetLookupSchema } from "../validators/clearance.validator.js";
import admin from "../utils/firebase.js";
import { broadcastEvent } from "../routes/driver-live.routes.js";
import { broadcastAdminEvent } from "../routes/admin-live.routes.js"; // ✅ NEW
import { lookupLoadSheets, getDeliveryDetail } from "../utils/couriermate.js";
import { uploadPhotoToDrive, deletePhotoFromDrive } from "../utils/googleDrive.js";

/* ======================================================
   LOAD SHEET → MAWB LOOKUP (CourierMate Mobile API)
====================================================== */
export async function lookupLoadSheetWaybills(req, res) {
  try {
    const { loadSheetNumbers } = loadSheetLookupSchema.parse(req.body);

    const { ok, records, error } = await lookupLoadSheets(loadSheetNumbers);

    const byNumber = new Map(records.map(r => [r.loadSheetNo, r]));

    // One entry per requested load sheet, in the order supplied, so the
    // frontend can flag anything with no MAWB — including every entry,
    // when the lookup itself failed (no internet, bad config, API down).
    const loadSheets = loadSheetNumbers.map(no => {
      const rec = byNumber.get(no);
      const mawbNo = rec?.mawbNo || "";
      return {
        loadSheetNo: no,
        mawbNo,
        pieces: rec?.pieces ?? null,
        found: Boolean(mawbNo)
      };
    });

    // Deduplicated MAWB list across every load sheet looked up this call —
    // two load sheets sharing a MAWB number collapse into one entry.
    const mawbs = [];
    const indexByMawb = new Map();
    for (const ls of loadSheets) {
      if (!ls.mawbNo) continue;
      if (indexByMawb.has(ls.mawbNo)) {
        mawbs[indexByMawb.get(ls.mawbNo)].fromLoadSheets.push(ls.loadSheetNo);
      } else {
        indexByMawb.set(ls.mawbNo, mawbs.length);
        mawbs.push({ mawbNumber: ls.mawbNo, fromLoadSheets: [ls.loadSheetNo] });
      }
    }

    res.json({ ok, error: error || null, loadSheets, mawbs });
  } catch (err) {
    console.error("LOOKUP LOAD SHEETS ERROR:", err);

    if (err.name === "ZodError") {
      return res.status(400).json({ message: err.errors });
    }

    res.status(500).json({ message: "Load sheet lookup failed" });
  }
}

/* ======================================================
   LOAD SHEET → DELIVERIES LOOKUP (for partial-clearance scanning)
====================================================== */
export async function getLoadSheetDeliveries(req, res) {
  try {
    const { loadSheetNumbers } = loadSheetLookupSchema.parse(req.body);

    const { ok, records, error } = await lookupLoadSheets(loadSheetNumbers);

    const byNumber = new Map(records.map(r => [r.loadSheetNo, r]));

    const loadSheets = loadSheetNumbers.map(no => {
      const rec = byNumber.get(no);
      return {
        loadSheetNo: no,
        deliveries: rec?.deliveries || []
      };
    });

    res.json({ ok, error: error || null, loadSheets });
  } catch (err) {
    console.error("LOOKUP LOAD SHEET DELIVERIES ERROR:", err);

    if (err.name === "ZodError") {
      return res.status(400).json({ message: err.errors });
    }

    res.status(500).json({ message: "Delivery lookup failed" });
  }
}

/* ======================================================
   DELIVERY DETAIL LOOKUP (CourierMate Mobile API)
   Sender/recipient contact detail for one delivery number — the Event
   Detail page's clickable delivery-number popup.
====================================================== */
export async function getDeliveryDetailById(req, res) {
  try {
    const { deliveryNo } = req.params;

    const { ok, record, error } = await getDeliveryDetail(deliveryNo);

    if (!ok) {
      return res.status(404).json({ message: error || "Delivery not found" });
    }

    res.json(record);
  } catch (err) {
    console.error("GET DELIVERY DETAIL ERROR:", err);
    res.status(500).json({ message: "Delivery lookup failed" });
  }
}

/* ======================================================
   EVENT INFO — read-only summary (the page a push notification opens)
   No actions, just the facts. Drivers can only see events lodged from
   or to their own branch; admin/office can see any.
====================================================== */
export async function getEventInfo(req, res) {
  try {
    const { eventId } = req.params;

    const event = await prisma.clearanceEvent.findUnique({
      where: { id: eventId },
      include: {
        agent: true,
        originBranch: true,
        destinationBranch: true,
        waybills: true,
        manifests: true,
        notes: { include: { user: true }, orderBy: { createdAt: "desc" } }
      }
    });

    if (!event) {
      return res.status(404).json({ message: "Event not found" });
    }

    if (
      req.user.role === "DRIVER" &&
      req.user.branchId !== event.originBranchId &&
      req.user.branchId !== event.destinationBranchId
    ) {
      return res.status(403).json({ message: "Not your branch's event" });
    }

    res.json({
      id: event.id,
      status: event.status,
      sameDayExpress: event.sameDayExpress,
      expectedClearableAt: event.expectedClearableAt,
      createdAt: event.createdAt,
      agent: { name: event.agent?.name, transportType: event.agent?.transportType },
      originBranch: { name: event.originBranch?.name },
      destinationBranch: { name: event.destinationBranch?.name },
      waybills: event.waybills.map(w => ({
        mawbNumber: w.mawbNumber,
        pieces: w.pieces,
        sourceLoadSheets: w.sourceLoadSheets
      })),
      manifests: event.manifests.map(m => ({ manifestNumber: m.manifestNumber })),
      notes: event.notes.map(n => ({
        id: n.id,
        note: n.note,
        createdAt: n.createdAt,
        user: { name: n.user?.name }
      }))
    });
  } catch (err) {
    console.error("GET EVENT INFO ERROR:", err);
    res.status(500).json({ message: "Failed to load event info" });
  }
}

/* ======================================================
   PUSH NOTIFICATION — NOTIFY DRIVERS OF NEW EVENT
====================================================== */
const PUSH_TIMEZONE = "Africa/Johannesburg";

// How long a Same Day Express event has to be cleared by the destination
// branch, counted from when it's lodged.
const SAME_DAY_EXPRESS_HOURS = 4;

/** "Fri, 05 Dec" for a normal event, or "Tue, 02 Dec, 16:30" for an
 *  express one (where the time of day matters). */
function formatClearable(date, express) {
  const opts = {
    timeZone: PUSH_TIMEZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
    ...(express ? { hour: "2-digit", minute: "2-digit", hour12: false } : {})
  };
  return date.toLocaleString("en-ZA", opts);
}

async function notifyBranchDrivers(branchId, event, info) {

  try {

    const tokens = await prisma.pushToken.findMany({
      where: { branchId }
    });

    if (!tokens.length) {
      console.log("No push tokens for branch", branchId);
      return;
    }

    const registrationTokens = tokens.map(t => t.token);

    console.log("Sending push to", registrationTokens.length, "devices");

    // If Firebase is not initialized locally, skip sending
    if (!admin.apps.length) {
      console.warn("Firebase not initialized — skipping push send");
      return;
    }

    const { agentName, originName, destinationName, waybillLabel } = info;

    const title = event.sameDayExpress
      ? `⚡ SAME DAY EXPRESS — ${agentName}`
      : `New Clearing Event — ${agentName}`;

    const body =
      `${originName} → ${destinationName}\n` +
      `Clearable: ${formatClearable(event.expectedClearableAt, event.sameDayExpress)}\n` +
      waybillLabel;

    // Data-only message (no `notification` block): the service worker
    // builds the notification itself from these fields, so it controls
    // what happens on tap — opening the read-only event info page —
    // instead of the browser just opening the site root (which landed
    // on the login screen). All values must be strings.
    await admin.messaging().sendEachForMulticast({
      tokens: registrationTokens,
      data: {
        title,
        body,
        eventId: String(event.id),
        url: `event-info/${event.id}`
      },
      android: { priority: "high" },
      webpush: { headers: { Urgency: "high" } }
    });

  } catch (err) {

    console.error("Push notification failed:", err);

  }

}

/* ======================================================
   DRIVER — FETCH EVENTS FOR BRANCH (QUEUE)
====================================================== */
export async function getAvailableClearanceEvents(req, res) {

  const { agentId } = req.query;

  if (!req.user.branchId) {
    return res
      .status(400)
      .json({ message: "Driver is not assigned to a branch" });
  }

  const today = startOfDay(new Date());

  const events = await prisma.clearanceEvent.findMany({
    where: {
      ...(agentId && { agentId }),
      destinationBranchId: req.user.branchId,
      status: {
        in: ["IN_TRANSIT", "AWAITING_CLEARANCE", "PARTIAL_OPEN"]
      }
    },
    include: {
      agent: true,
      originBranch: true,
      destinationBranch: true,
      manifests: true,
      waybills: true,
      notes: { include: { user: true }, orderBy: { createdAt: "desc" } },
      photos: { include: { uploadedBy: true }, orderBy: { createdAt: "desc" } },
      exceptions: {
        where: { resolvedAt: null },
        include: { clearanceEventWaybill: true, deliveries: true }
      }
    },
    orderBy: {
      expectedClearableAt: "asc"
    }
  });

  const enriched = events.map(event => {

    let overdue = false;

    if (event.agent.transportType === "AIR") {
      overdue = today > event.expectedClearableAt;
    }

    if (event.agent.transportType === "ROAD") {
      overdue = today > addDays(event.expectedClearableAt, 5);
    }

    return {
      ...event,
      overdue
    };

  });

  res.json(enriched);

}

/* ======================================================
   CREATE CLEARANCE EVENT
====================================================== */
export async function createClearanceEvent(req, res) {

  try {

    let input = { ...req.body };

    // When the request is multipart/form-data (photos attached at
    // creation time), these arrive as JSON-encoded strings rather than
    // real arrays — parse them back before validating.
    if (typeof input.waybills === "string") {
      try {
        input.waybills = JSON.parse(input.waybills);
      } catch {
        return res.status(400).json({ message: "Invalid waybills payload" });
      }
    }

    if (typeof input.manifestNumbers === "string") {
      try {
        input.manifestNumbers = JSON.parse(input.manifestNumbers);
      } catch {
        return res.status(400).json({ message: "Invalid manifestNumbers payload" });
      }
    }

    // Multipart form fields are always strings — "true"/"false" here.
    if (typeof input.sameDayExpress === "string") {
      input.sameDayExpress = input.sameDayExpress === "true";
    }

    if (req.user.role === "DRIVER") {

      if (!req.user.branchId) {
        return res
          .status(400)
          .json({ message: "Driver has no branch assigned" });
      }

      input.originBranchId = req.user.branchId;

      if (input.destinationBranchId === req.user.branchId) {
        return res.status(400).json({
          message: "Destination cannot be the same as origin branch"
        });
      }

    }

    const parsed = createClearanceSchema.parse(input);

    // Defensive de-dupe server-side too, in case duplicate MAWB numbers
    // slip through from the client (the DB-level unique constraint would
    // otherwise reject the whole create).
    const dedupedWaybills = [];
    const seenMawb = new Set();
    for (const w of parsed.waybills) {
      if (!seenMawb.has(w.mawbNumber)) {
        seenMawb.add(w.mawbNumber);
        dedupedWaybills.push(w);
      }
    }

    const agent = await prisma.agent.findUnique({
      where: { id: parsed.agentId }
    });

    if (!agent) {
      return res.status(400).json({ message: "Invalid agent" });
    }

    let expectedClearableAt = new Date();

    if (agent.transportType === "AIR") {
      expectedClearableAt = addDays(expectedClearableAt, 1);
    }

    if (agent.transportType === "ROAD") {
      expectedClearableAt = addDays(expectedClearableAt, 3);
    }

    // Same Day Express overrides the agent's usual turnaround: it's due
    // within hours of lodging, not days.
    if (parsed.sameDayExpress) {
      expectedClearableAt = addHours(new Date(), SAME_DAY_EXPRESS_HOURS);
    }

    // A single create with nested connectOrCreate for manifests (instead
    // of a create + one upsert per manifest + a follow-up update) avoids
    // a sequential round-trip to the DB per manifest number. That extra
    // per-manifest latency over the remote Supabase pooler was blowing
    // past Prisma's default 5s interactive-transaction timeout once a
    // handful of manifests were entered. Raising the timeout as well,
    // as a safety margin for slower connections.
    const event = await prisma.$transaction(
      async tx => {

        const clearanceEvent = await tx.clearanceEvent.create({
          data: {
            originBranch: { connect: { id: parsed.originBranchId } },
            destinationBranch: { connect: { id: parsed.destinationBranchId } },
            agent: { connect: { id: parsed.agentId } },
            createdBy: { connect: { id: req.user.id } },
            expectedClearableAt,
            sameDayExpress: parsed.sameDayExpress,
            status: "IN_TRANSIT",
            waybills: {
              create: dedupedWaybills.map(w => ({
                mawbNumber: w.mawbNumber,
                pieces: w.pieces ?? null,
                sourceLoadSheets: w.sourceLoadSheets || []
              }))
            },
            manifests: {
              connectOrCreate: parsed.manifestNumbers.map(manifestNumber => ({
                where: { manifestNumber },
                create: { manifestNumber }
              }))
            }
          }
        });

        return clearanceEvent;

      },
      { timeout: 15000, maxWait: 10000 }
    );

    /* -------------------------------
       PHOTOS ATTACHED AT CREATION TIME
       (manual waybill / pallets handed over — the lodging driver has no
       other chance to add these once the event is submitted, so they're
       uploaded here rather than requiring a follow-up visit to the event)
    -------------------------------- */
    if (Array.isArray(req.files) && req.files.length > 0) {
      for (const file of req.files) {
        try {
          const filename = `event-${event.id}-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 8)}.jpg`;

          const { fileId, url } = await uploadPhotoToDrive(
            file.buffer,
            filename,
            file.mimetype
          );

          await prisma.eventPhoto.create({
            data: {
              clearanceEvent: { connect: { id: event.id } },
              uploadedBy: { connect: { id: req.user.id } },
              filename,
              driveFileId: fileId,
              url
            }
          });
        } catch (photoErr) {
          // Don't let a single failed photo upload fail the whole event
          // creation — the event itself is already saved by this point.
          console.error("CREATE-TIME PHOTO UPLOAD ERROR:", photoErr);
        }
      }
    }

    /* -------------------------------
       PUSH NOTIFICATIONS
    -------------------------------- */
    const branches = await prisma.branch.findMany({
      where: { id: { in: [parsed.originBranchId, parsed.destinationBranchId] } }
    });
    const branchName = id => branches.find(b => b.id === id)?.name || "Unknown branch";

    notifyBranchDrivers(parsed.destinationBranchId, event, {
      agentName: agent.name,
      originName: branchName(parsed.originBranchId),
      destinationName: branchName(parsed.destinationBranchId),
      waybillLabel: dedupedWaybills.map(w => w.mawbNumber).join(", ")
    });

    /* -------------------------------
       DRIVER SSE
    -------------------------------- */
    broadcastEvent(parsed.destinationBranchId, {
      type: "NEW_EVENT",
      eventId: event.id
    });

    /* -------------------------------
       ADMIN SSE  ✅ NEW
    -------------------------------- */
    broadcastAdminEvent({
      type: "NEW_EVENT",
      eventId: event.id
    });

    res.status(201).json(event);

  } catch (err) {

    console.error("CREATE CLEARANCE ERROR:", err);

    if (err.name === "ZodError") {
      return res.status(400).json({ message: err.errors });
    }

    res.status(500).json({ message: "Failed to create clearance event" });

  }

}

/* ======================================================
   EVENT NOTES — add a timestamped, attributed note to an event
   (visible on both the Events and Exceptions views).
====================================================== */
const addNoteSchema = z.object({
  note: z.string().min(1)
});

export async function addEventNote(req, res) {
  try {

    const { eventId } = req.params;
    const { note } = addNoteSchema.parse(req.body);

    const created = await prisma.eventNote.create({
      data: {
        clearanceEvent: { connect: { id: eventId } },
        user: { connect: { id: req.user.id } },
        note
      },
      include: { user: true }
    });

    res.status(201).json(created);

  } catch (err) {

    console.error("ADD EVENT NOTE ERROR:", err);

    if (err.name === "ZodError") {
      return res.status(400).json({ message: err.errors });
    }

    res.status(500).json({ message: "Failed to add note" });

  }
}

/* ======================================================
   EVENT PHOTOS — attach a photo (e.g. manual waybill, pallets being
   handed over) to an event. The file is compressed/resized client-side
   before it ever reaches here, to keep the driver's mobile data usage
   down; multer just persists whatever arrives.
====================================================== */
export async function addEventPhoto(req, res) {
  try {

    const { eventId } = req.params;

    if (!req.file) {
      return res.status(400).json({ message: "No photo uploaded" });
    }

    const filename = `event-${eventId}-${Date.now()}.jpg`;

    const { fileId, url } = await uploadPhotoToDrive(
      req.file.buffer,
      filename,
      req.file.mimetype
    );

    const created = await prisma.eventPhoto.create({
      data: {
        clearanceEvent: { connect: { id: eventId } },
        uploadedBy: { connect: { id: req.user.id } },
        filename,
        driveFileId: fileId,
        url,
        caption: req.body.caption || null
      },
      include: { uploadedBy: true }
    });

    res.status(201).json(created);

  } catch (err) {

    console.error("ADD EVENT PHOTO ERROR:", err);
    res.status(500).json({ message: err.message || "Failed to upload photo" });

  }
}

export async function deleteEventPhoto(req, res) {
  try {

    const { photoId } = req.params;

    const photo = await prisma.eventPhoto.findUnique({ where: { id: photoId } });

    if (!photo) {
      return res.status(404).json({ message: "Photo not found" });
    }

    await prisma.eventPhoto.delete({ where: { id: photoId } });

    // Best-effort cleanup on Drive — shouldn't block the DB delete either way.
    await deletePhotoFromDrive(photo.driveFileId);

    res.json({ success: true });

  } catch (err) {

    console.error("DELETE EVENT PHOTO ERROR:", err);
    res.status(500).json({ message: "Failed to delete photo" });

  }
}