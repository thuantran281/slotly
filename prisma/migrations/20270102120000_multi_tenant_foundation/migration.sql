-- Tenant-scoped customers: the same email can belong to different salons.
ALTER TABLE "Customer" ADD COLUMN "businessId" TEXT;

UPDATE "Customer" AS c
SET "businessId" = b."businessId"
FROM (
    SELECT "customerId", MIN("businessId") AS "businessId"
    FROM "Booking"
    GROUP BY "customerId"
) AS b
WHERE c."id" = b."customerId";

-- Customers with no bookings cannot be attributed through a booking. If the
-- database only has one business (the single-tenant upgrade path), keep them
-- and attach them to it; otherwise drop unreachable orphan rows.
UPDATE "Customer"
SET "businessId" = (SELECT "id" FROM "Business" ORDER BY "id" ASC LIMIT 1)
WHERE "businessId" IS NULL
  AND (SELECT COUNT(*) FROM "Business") = 1;

DELETE FROM "Customer" WHERE "businessId" IS NULL;

ALTER TABLE "Customer" ALTER COLUMN "businessId" SET NOT NULL;
DROP INDEX IF EXISTS "Customer_email_key";
CREATE UNIQUE INDEX "Customer_businessId_email_key" ON "Customer"("businessId", "email");
ALTER TABLE "Customer"
ADD CONSTRAINT "Customer_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant attribution on outbox rows, backfilled from the booking.
ALTER TABLE "EmailOutbox" ADD COLUMN "businessId" TEXT;

UPDATE "EmailOutbox" AS e
SET "businessId" = b."businessId"
FROM "Booking" AS b
WHERE e."bookingId" = b."id";

-- The previous application only enqueued booking notifications, so rows
-- without a booking are unreachable/orphaned.
DELETE FROM "EmailOutbox" WHERE "businessId" IS NULL;

ALTER TABLE "EmailOutbox" ALTER COLUMN "businessId" SET NOT NULL;
ALTER TABLE "EmailOutbox"
ADD CONSTRAINT "EmailOutbox_businessId_fkey"
FOREIGN KEY ("businessId") REFERENCES "Business"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "EmailOutbox_businessId_status_nextAttemptAt_idx"
ON "EmailOutbox"("businessId", "status", "nextAttemptAt");

-- Session revocation: JWT carries the version it was issued with.
ALTER TABLE "User" ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0;
