import prisma from "../prisma.js";
import {
  successSchema,
  partialSchema,
  failedSchema
} from "../validators/clearance-actions.validator.js";

import { broadcastEvent } from "../routes/driver-live.routes.js";
import { broadcastAdminEvent } from "../routes/admin-live.routes.js"; // ✅ NEW

/**
 * Driver - Successful clearance
 */
export async function clearSuccess(req, res) {

  const input = successSchema.parse(req.body);

  const event = await prisma.clearanceEvent.update({
    where: { id: input.clearanceEventId },
    data: {
      status: "CLEARED_SUCCESS",
      clearedAt: new Date(),
      clearedBy: { connect: { id: req.user.id } }
    }
  });

  // Resolve any still-open exceptions now that the balance has been cleared.
  await prisma.clearanceException.updateMany({
    where: { clearanceEventId: event.id, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedByUserId: req.user.id }
  });

  // Driver SSE
  broadcastEvent(req.user.branchId, {
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  // Admin SSE ✅ NEW
  broadcastAdminEvent({
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  res.json(event);
}


/**
 * Driver - Partial clearance
 *
 * Captures, per affected MAWB, how many pieces were short and (optionally)
 * exactly which delivery numbers were received vs missing, so warehouse
 * staff can pre-alert the right parties about which parcels are delayed.
 */
export async function clearPartial(req, res) {

  try {

    const input = partialSchema.parse(req.body);

    const event = await prisma.$transaction(async tx => {

      const updated = await tx.clearanceEvent.update({
        where: { id: input.clearanceEventId },
        data: {
          status: "PARTIAL_OPEN",
          firstClearedAt: new Date(),
          firstClearedBy: { connect: { id: req.user.id } },
          clearedAt: null,
          clearedBy: { connect: { id: req.user.id } }
        }
      });

      for (const item of input.items) {

        const reason =
          input.note?.trim() ||
          `Short on arrival (${item.piecesShort} piece${item.piecesShort === 1 ? "" : "s"})`;

        await tx.clearanceException.create({
          data: {
            clearanceEvent: { connect: { id: input.clearanceEventId } },
            clearanceEventWaybill: { connect: { id: item.clearanceEventWaybillId } },
            piecesShort: item.piecesShort,
            reason,
            deliveries: item.deliveries.length
              ? {
                  create: item.deliveries.map(d => ({
                    deliveryNo: d.deliveryNo,
                    pieceNumber: d.pieceNumber,
                    totalPieces: d.totalPieces ?? null,
                    received: d.received
                  }))
                }
              : undefined
          }
        });

      }

      if (input.note?.trim()) {
        await tx.eventNote.create({
          data: {
            clearanceEvent: { connect: { id: input.clearanceEventId } },
            user: { connect: { id: req.user.id } },
            note: input.note.trim()
          }
        });
      }

      return updated;

    }, { timeout: 15000, maxWait: 10000 });

    broadcastEvent(req.user.branchId, {
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    // Admin SSE ✅ NEW
    broadcastAdminEvent({
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    res.json({ success: true });

  } catch (err) {

    console.error(err);

    if (err.name === "ZodError") {
      return res.status(400).json({ message: err.errors });
    }

    res.status(500).json({ message: "Failed to partially clear event" });

  }

}


/**
 * Driver - Failed clearance
 */
export async function clearFailed(req, res) {

  console.log("❌ FAIL ENDPOINT HIT:", req.body);

  const input = failedSchema.parse(req.body);

  const event = await prisma.$transaction(async tx => {

    const updated = await tx.clearanceEvent.update({
      where: { id: input.clearanceEventId },
      data: {
        status: "CLEARED_FAILED",
        clearedAt: new Date(),
        clearedBy: { connect: { id: req.user.id } }
      }
    });

    // Resolve any still-open exceptions (e.g. from an earlier partial
    // clearance) now that the event is being closed out as failed — done
    // before creating the new one below so it isn't swept up too.
    await tx.clearanceException.updateMany({
      where: {
        clearanceEventId: input.clearanceEventId,
        resolvedAt: null
      },
      data: { resolvedAt: new Date(), resolvedByUserId: req.user.id }
    });

    await tx.clearanceException.create({
      data: {
        clearanceEvent: { connect: { id: input.clearanceEventId } },
        reason: input.reason
      }
    });

    return updated;

  });

  broadcastEvent(req.user.branchId, {
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  // Admin SSE ✅ NEW
  broadcastAdminEvent({
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  res.json({ success: true });

}


/**
 * Admin - Override / Close event
 */
export async function adminOverride(req, res) {

  const { clearanceEventId } = req.body;

  const event = await prisma.clearanceEvent.update({
    where: { id: clearanceEventId },
    data: {
      status: "ADMIN_CLOSED",
      clearedAt: new Date(),
      clearedBy: { connect: { id: req.user.id } }
    }
  });

  // Resolve any still-open exceptions now that the event is force-closed.
  await prisma.clearanceException.updateMany({
    where: { clearanceEventId: event.id, resolvedAt: null },
    data: { resolvedAt: new Date(), resolvedByUserId: req.user.id }
  });

  broadcastEvent(event.destinationBranchId, {
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  // Admin SSE ✅ NEW
  broadcastAdminEvent({
    type: "EVENT_UPDATED",
    eventId: event.id,
    status: event.status
  });

  res.json(event);

}


/**
 * Admin - Close event as success
 */
export async function adminCloseSuccess(req, res) {

  try {

    const { clearanceEventId } = req.body;

    const event = await prisma.clearanceEvent.update({
      where: { id: clearanceEventId },
      data: {
        status: "CLEARED_SUCCESS",
        clearedAt: new Date(),
        clearedBy: { connect: { id: req.user.id } }
      }
    });

    // Resolve any still-open exceptions now that the balance has been cleared.
    await prisma.clearanceException.updateMany({
      where: { clearanceEventId: event.id, resolvedAt: null },
      data: { resolvedAt: new Date(), resolvedByUserId: req.user.id }
    });

    broadcastEvent(event.destinationBranchId, {
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    // Admin SSE ✅ NEW
    broadcastAdminEvent({
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    res.json({ success: true });

  } catch (err) {

    console.error(err);
    res.status(500).json({ message: "Failed to close as success" });

  }

}


/**
 * Admin - Close event as failed
 */
export async function adminCloseFailed(req, res) {

  try {

    const { clearanceEventId, reason } = req.body;

    const event = await prisma.$transaction(async tx => {

      const updated = await tx.clearanceEvent.update({
        where: { id: clearanceEventId },
        data: {
          status: "CLEARED_FAILED",
          clearedAt: new Date(),
          clearedBy: { connect: { id: req.user.id } }
        }
      });

      // Resolve any still-open exceptions (e.g. from an earlier partial
      // clearance) now that the event is being closed out as failed —
      // done before creating the new one below so it isn't swept up too.
      await tx.clearanceException.updateMany({
        where: {
          clearanceEventId,
          resolvedAt: null
        },
        data: { resolvedAt: new Date(), resolvedByUserId: req.user.id }
      });

      await tx.clearanceException.create({
        data: {
          clearanceEvent: { connect: { id: clearanceEventId } },
          reason
        }
      });

      return updated;

    });

    broadcastEvent(event.destinationBranchId, {
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    // Admin SSE ✅ NEW
    broadcastAdminEvent({
      type: "EVENT_UPDATED",
      eventId: event.id,
      status: event.status
    });

    res.json({ success: true });

  } catch (err) {

    console.error(err);
    res.status(500).json({ message: "Failed to close as failed" });

  }

}