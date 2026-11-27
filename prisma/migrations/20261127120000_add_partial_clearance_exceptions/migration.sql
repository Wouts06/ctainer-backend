-- AlterTable: record which Load Sheet(s) each MAWB came from
ALTER TABLE "ClearanceEventWaybill" ADD COLUMN "sourceLoadSheets" TEXT[] NOT NULL DEFAULT '{}';

-- AlterTable: link a shortage exception to a specific MAWB + pieces short
ALTER TABLE "ClearanceException" ADD COLUMN "clearanceEventWaybillId" TEXT;
ALTER TABLE "ClearanceException" ADD COLUMN "piecesShort" INTEGER;

-- AddForeignKey
ALTER TABLE "ClearanceException" ADD CONSTRAINT "ClearanceException_clearanceEventWaybillId_fkey" FOREIGN KEY ("clearanceEventWaybillId") REFERENCES "ClearanceEventWaybill"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable: per-delivery received/missing cross-reference for a shortage
CREATE TABLE "ClearanceExceptionDelivery" (
    "id" TEXT NOT NULL,
    "exceptionId" TEXT NOT NULL,
    "deliveryNo" TEXT NOT NULL,
    "received" BOOLEAN NOT NULL DEFAULT false,
    "pieces" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClearanceExceptionDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClearanceExceptionDelivery_exceptionId_deliveryNo_key" ON "ClearanceExceptionDelivery"("exceptionId", "deliveryNo");

-- AddForeignKey
ALTER TABLE "ClearanceExceptionDelivery" ADD CONSTRAINT "ClearanceExceptionDelivery_exceptionId_fkey" FOREIGN KEY ("exceptionId") REFERENCES "ClearanceException"("id") ON DELETE CASCADE ON UPDATE CASCADE;
