import prisma from "../prisma.js";

export async function getDriverEvents(req, res) {
  const events = await prisma.clearanceEvent.findMany({
    where: {
      destinationBranchId: req.user.branchId,
      status: {
        in: ["IN_TRANSIT", "AWAITING_CLEARANCE", "PARTIAL_OPEN"]
      }
    },
    include: {
      agent: true,
      originBranch: true,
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

  res.json(events);
}

export async function createDriverEvent(req, res) {
  const {
    destinationBranchId,
    agentId,
    waybills,
    manifestNumbers
  } = req.body;

  // Dedupe by MAWB number, same as the main /clearance create endpoint.
  const dedupedWaybills = [];
  const seenMawb = new Set();
  for (const w of waybills || []) {
    if (w?.mawbNumber && !seenMawb.has(w.mawbNumber)) {
      seenMawb.add(w.mawbNumber);
      dedupedWaybills.push(w);
    }
  }

  const event = await prisma.clearanceEvent.create({
    data: {
      originBranchId: req.user.branchId,
      destinationBranchId,
      agentId,
      expectedClearableAt: new Date(),
      createdByUserId: req.user.id,
      waybills: {
        create: dedupedWaybills.map(w => ({
          mawbNumber: w.mawbNumber,
          pieces: w.pieces ?? null,
          sourceLoadSheets: w.sourceLoadSheets || []
        }))
      },
      manifests: {
        connectOrCreate: manifestNumbers.map(m => ({
          where: { manifestNumber: m },
          create: { manifestNumber: m }
        }))
      }
    }
  });

  res.json(event);
}

export async function getMyDriverEvents(req, res) {
  const events = await prisma.clearanceEvent.findMany({
    where: {
      createdByUserId: req.user.id
    },
    include: {
      agent: true,
      destinationBranch: true
    },
    orderBy: {
      createdAt: "desc"
    }
  });

  res.json(events);
}