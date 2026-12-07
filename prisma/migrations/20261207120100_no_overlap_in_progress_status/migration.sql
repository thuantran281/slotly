-- BR-03: IN_PROGRESS appointments still occupy the stylist's time, so they
-- must be part of the no-overlap exclusion constraint.
ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS no_overlap;

ALTER TABLE "Booking"
ADD CONSTRAINT no_overlap
EXCLUDE USING gist (
  "stylistId" WITH =,
  tsrange("startsAt", "blockedUntil", '[)') WITH &&
) WHERE (status IN ('PENDING', 'CONFIRMED', 'IN_PROGRESS'));
