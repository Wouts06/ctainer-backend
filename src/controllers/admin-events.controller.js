import prisma from "../prisma.js";

export async function getAdminEvents(req, res) {
  try {

    const { status, branchId } = req.query;

    const where = {};

    const now = new Date();

    const startOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );

    const endOfToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1
    );

    // 🔹 Filter by destination branch (UUID string)
    if (branchId && branchId !== "") {
      where.destinationBranchId = branchId;
    }

    // 🔹 Status filters
    if (status === "open") {
      where.status = {
        in: ["IN_TRANSIT", "AWAITING_CLEARANCE", "PARTIAL_OPEN"]
      };
    }

    else if (status === "overdue") {
      // ✅ FIX: use NOW instead of startOfToday
      where.expectedClearableAt = {
        lt: now
      };
    }

    else if (status === "due-today") {
      where.expectedClearableAt = {
        gte: startOfToday,
        lt: endOfToday
      };
    }

    else if (status === "upcoming") {
      // ✅ Better alignment with real-time logic
      where.expectedClearableAt = {
        gte: now
      };
    }

    else if (status === "clearedToday") {
      where.clearedAt = {
        gte: startOfToday
      };
    }

    else if (status === "exceptions") {
      where.status = "CLEARED_FAILED";
    }

    const events = await prisma.clearanceEvent.findMany({
      where,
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
        createdAt: "desc"
      }
    });

    res.json(events);

  } catch (err) {
    console.error("Admin events error:", err);
    res.status(500).json({ message: "Failed to load admin events" });
  }
}

/**
 * Full detail for a single event — everything the Event Detail page
 * shows: the lifecycle timeline (who lodged/cleared/partially cleared
 * it and when), every MAWB with its source load sheets, every note and
 * photo, and every exception this event has ever had (resolved and
 * unresolved) with its full missing/received delivery breakdown — not
 * just the still-open ones getAdminEvents returns.
 */
export async function getAdminEventDetail(req, res) {
  try {

    const { id } = req.params;

    const event = await prisma.clearanceEvent.findUnique({
      where: { id },
      include: {
        agent: true,
        originBranch: true,
        destinationBranch: true,
        manifests: true,
        waybills: true,
        createdBy: true,
        clearedBy: true,
        firstClearedBy: true,
        notes: { include: { user: true }, orderBy: { createdAt: "asc" } },
        photos: { include: { uploadedBy: true }, orderBy: { createdAt: "desc" } },
        exceptions: {
          include: {
            clearanceEventWaybill: true,
            deliveries: { orderBy: { deliveryNo: "asc" } },
            resolvedBy: true
          },
          orderBy: { createdAt: "asc" }
        }
      }
    });

    if (!event) {
      return res.status(404).json({ message: "Event not found" });
    }

    res.json(event);

  } catch (err) {
    console.error("Admin event detail error:", err);
    res.status(500).json({ message: "Failed to load event detail" });
  }
}