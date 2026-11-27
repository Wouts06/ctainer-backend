import { z } from "zod";

export const successSchema = z.object({
  clearanceEventId: z.string().uuid()
});

const exceptionDeliverySchema = z.object({
  deliveryNo: z.string().min(1),
  pieceNumber: z.coerce.number().int().positive(),
  totalPieces: z.coerce.number().int().positive().nullable().optional(),
  received: z.boolean()
});

const partialItemSchema = z.object({
  clearanceEventWaybillId: z.string().min(1),
  piecesShort: z.coerce.number().int().positive(),
  deliveries: z.array(exceptionDeliverySchema).optional().default([])
});

export const partialSchema = z.object({
  clearanceEventId: z.string(),
  note: z.string().optional(),
  items: z.array(partialItemSchema).min(1)
});

export const failedSchema = z.object({
  clearanceEventId: z.string().uuid(),
  reason: z.string().min(3)
});
