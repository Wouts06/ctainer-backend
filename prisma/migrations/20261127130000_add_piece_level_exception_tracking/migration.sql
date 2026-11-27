-- Move delivery exception tracking from one row per delivery to one row
-- per individual piece of a delivery, so a partially-received delivery
-- (e.g. 2 of 3 pieces) can be recorded precisely instead of as a single
-- all-or-nothing flag.

-- Drop the old delivery-level unique index.
DROP INDEX "ClearanceExceptionDelivery_exceptionId_deliveryNo_key";

-- Add the piece number. Existing rows (if any) are treated as piece 1,
-- matching how they were recorded under the old whole-delivery model.
ALTER TABLE "ClearanceExceptionDelivery" ADD COLUMN "pieceNumber" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ClearanceExceptionDelivery" ALTER COLUMN "pieceNumber" DROP DEFAULT;

-- Rename "pieces" (the delivery's total piece count) to "totalPieces" now
-- that this row represents one piece, not the whole delivery.
ALTER TABLE "ClearanceExceptionDelivery" RENAME COLUMN "pieces" TO "totalPieces";

-- New unique index at piece granularity.
CREATE UNIQUE INDEX "ClearanceExceptionDelivery_exceptionId_deliveryNo_pieceNumber_key" ON "ClearanceExceptionDelivery"("exceptionId", "deliveryNo", "pieceNumber");
