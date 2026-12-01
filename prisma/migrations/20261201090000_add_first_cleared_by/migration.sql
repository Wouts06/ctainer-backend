-- AlterTable
ALTER TABLE "ClearanceEvent" ADD COLUMN "firstClearedByUserId" TEXT;

-- AddForeignKey
ALTER TABLE "ClearanceEvent" ADD CONSTRAINT "ClearanceEvent_firstClearedByUserId_fkey" FOREIGN KEY ("firstClearedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
