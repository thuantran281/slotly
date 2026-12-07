-- BR-03: prevent double-booking at the database level.
-- Apply after `prisma migrate dev` (Prisma cannot express exclusion constraints).
-- Intended for a future raw SQL migration in prisma/migrations/.

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
ADD CONSTRAINT no_overlap
EXCLUDE USING gist (
  "stylistId" WITH =,
  tsrange("startsAt", "blockedUntil", '[)') WITH &&
) WHERE (status IN ('PENDING', 'CONFIRMED', 'IN_PROGRESS'));
