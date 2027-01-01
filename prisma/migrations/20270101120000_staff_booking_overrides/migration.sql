-- AlterTable
ALTER TABLE "Booking"
ADD COLUMN "cancelledByUserId" TEXT,
ADD COLUMN "rescheduledAt" TIMESTAMP(3),
ADD COLUMN "rescheduledByUserId" TEXT,
ADD COLUMN "rescheduledFrom" TIMESTAMP(3);

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_cancelledByUserId_fkey" FOREIGN KEY ("cancelledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_rescheduledByUserId_fkey" FOREIGN KEY ("rescheduledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
