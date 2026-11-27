-- CreateTable
CREATE TABLE "EventNote" (
    "id" TEXT NOT NULL,
    "clearanceEventId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventNote_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "EventNote" ADD CONSTRAINT "EventNote_clearanceEventId_fkey" FOREIGN KEY ("clearanceEventId") REFERENCES "ClearanceEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventNote" ADD CONSTRAINT "EventNote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
