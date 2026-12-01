import crypto from "crypto";
import prisma from "../prisma.js";

/**
 * Admin bulk clear — closes old, still-open events in one go so staff
 * get a clean queue. Events are closed as ADMIN_CLOSED, flagged
 * bulkCleared, any open exceptions are resolved, and an audit note is
 * added to each event.
 *
 * Protected by ADMIN role AND a separate password held only in the
 * BULK_CLEAR_PASSWORD environment variable (never in the code or repo).
 */

const OPEN_STATUSES = ["LODGED", "IN_TRANSIT", "AWAITING_CLEARANCE", "PARTIAL_OPEN"];

// Simple in-memory brute-force guard: 5 wrong passwords / 15 min / user
const attempts = new Map();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

function isLocked(userId) {
  const rec = attempts.get(userId);
  if (!rec) return false;
  if (Date.now() - rec.first > WINDOW_MS) {
    attempts.delete(userId);
    return false;
  }
  return rec.count >= MAX_ATTEMPTS;
}

function recordFailure(userId) {
  const rec = attempts.get(userId);
  if (!rec || Date.now() - rec.first > WINDOW_MS) {
    attempts.set(userId, { count: 1, first: Date.now() });
  } else {
    rec.count += 1;
  }
}

function passwordMatches(supplied) {
  const expected = process.env.BULK_CLEAR_PASSWORD;
  if (!expected) return null; // not configured
  const a = crypto.createHash("sha256").update(String(supplied || "")).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function buildWhere(before, branchId) {
  const where = {
    status: { in: OPEN_STATUSES },
    createdAt: { lt: before }
  };
  if (branchId) where.destinationBranchId = branchId;
  return where;
}

function parseBefore(raw) {
  // Date picked in the UI (YYYY-MM-DD): everything lodged BEFORE the start of that day.
  const d = new Date(`${raw}T00:00:00`);
  if (!raw || isNaN(d.getTime())) return null;
  if (d.getTime() > Date.now()) return null;
  return d;
}

export async function previewBulkClear(req, res) {
  try {
    const before = parseBefore(req.body.before);
    if (!before) return res.status(400).json({ message: "Choose a valid date that is not in the future" });

    const where = buildWhere(before, req.body.branchId || null);

    const [total, byStatus] = await Promise.all([
      prisma.clearanceEvent.count({ where }),
      prisma.clearanceEvent.groupBy({ by: ["status"], where, _count: { _all: true } })
    ]);

    res.json({
      total,
      byStatus: byStatus.map(r => ({ status: r.status, count: r._count._all }))
    });
  } catch (err) {
    console.error("Bulk clear preview error:", err);
    res.status(500).json({ message: "Failed to preview bulk clear" });
  }
}

export async function runBulkClear(req, res) {
  try {
    const userId = req.user.id;

    if (isLocked(userId)) {
      return res.status(429).json({ message: "Too many wrong passwords. Try again in 15 minutes." });
    }

    const match = passwordMatches(req.body.password);
    if (match === null) {
      return res.status(503).json({ message: "Bulk clear is not configured on the server (BULK_CLEAR_PASSWORD missing)" });
    }
    if (!match) {
      recordFailure(userId);
      return res.status(403).json({ message: "Incorrect password" });
    }
    attempts.delete(userId);

    const before = parseBefore(req.body.before);
    if (!before) return res.status(400).json({ message: "Choose a valid date that is not in the future" });

    const where = buildWhere(before, req.body.branchId || null);

    const events = await prisma.clearanceEvent.findMany({ where, select: { id: true } });
    const ids = events.map(e => e.id);

    // Guard against the preview going stale: the UI sends the count it showed.
    if (typeof req.body.expectedCount === "number" && req.body.expectedCount !== ids.length) {
      return res.status(409).json({
        message: `The number of matching events changed (${ids.length} now). Please preview again.`
      });
    }

    if (ids.length === 0) return res.json({ cleared: 0 });

    const now = new Date();
    const dateLabel = before.toISOString().slice(0, 10);

    await prisma.$transaction([
      prisma.clearanceEvent.updateMany({
        where: { id: { in: ids } },
        data: {
          status: "ADMIN_CLOSED",
          clearedAt: now,
          clearedByUserId: userId,
          bulkCleared: true
        }
      }),
      prisma.clearanceException.updateMany({
        where: { clearanceEventId: { in: ids }, resolvedAt: null },
        data: { resolvedAt: now, resolvedByUserId: userId }
      }),
      prisma.eventNote.createMany({
        data: ids.map(id => ({
          clearanceEventId: id,
          userId,
          note: `Bulk cleared by admin (events lodged before ${dateLabel})`
        }))
      })
    ]);

    console.log(`[bulk-clear] admin ${userId} cleared ${ids.length} events lodged before ${dateLabel}`);

    res.json({ cleared: ids.length });
  } catch (err) {
    console.error("Bulk clear error:", err);
    res.status(500).json({ message: "Bulk clear failed" });
  }
}
