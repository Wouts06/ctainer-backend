-- CreateTable
CREATE TABLE "ClearanceEventWaybill" (
    "id" TEXT NOT NULL,
    "clearanceEventId" TEXT NOT NULL,
    "mawbNumber" TEXT NOT NULL,
    "pieces" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClearanceEventWaybill_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClearanceEventWaybill_clearanceEventId_mawbNumber_key" ON "ClearanceEventWaybill"("clearanceEventId", "mawbNumber");

-- AddForeignKey
ALTER TABLE "ClearanceEventWaybill" ADD CONSTRAINT "ClearanceEventWaybill_clearanceEventId_fkey" FOREIGN KEY ("clearanceEventId") REFERENCES "ClearanceEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill: carry each existing event's single agentWaybill value into the
-- new one-to-many table as its first MAWB entry. Pieces is left NULL for
-- these historical rows since no per-MAWB piece count was ever recorded
-- under the old single-waybill model.
INSERT INTO "ClearanceEventWaybill" ("id", "clearanceEventId", "mawbNumber", "pieces", "createdAt")
SELECT
    md5(random()::text || clock_timestamp()::text || "id")::uuid::text,
    "id",
    "agentWaybill",
    NULL,
    now()
FROM "ClearanceEvent"
WHERE "agentWaybill" IS NOT NULL AND "agentWaybill" <> '';

-- DropColumn
ALTER TABLE "ClearanceEvent" DROP COLUMN "agentWaybill";
