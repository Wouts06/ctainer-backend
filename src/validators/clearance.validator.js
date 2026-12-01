import { z } from "zod";

const waybillSchema = z.object({
  mawbNumber: z.string().min(1),
  pieces: z.coerce.number().int().positive().nullable().optional(),
  sourceLoadSheets: z.array(z.string()).optional().default([])
});

export const createClearanceSchema = z.object({
  originBranchId: z.string().uuid(),
  destinationBranchId: z.string().uuid(),
  agentId: z.string().uuid(),
  waybills: z.array(waybillSchema).min(1),
  manifestNumbers: z.array(z.string().min(1)).min(1),
  sameDayExpress: z.boolean().optional().default(false)
});

export const loadSheetLookupSchema = z.object({
  loadSheetNumbers: z.array(z.string().min(1)).min(1)
});
