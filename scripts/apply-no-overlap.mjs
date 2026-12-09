import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

try {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS btree_gist;`);
  // Drop first so an older predicate (e.g. without IN_PROGRESS) is upgraded.
  await prisma.$executeRawUnsafe(
    `ALTER TABLE "Booking" DROP CONSTRAINT IF EXISTS no_overlap;`,
  );
  await prisma.$executeRawUnsafe(`
    ALTER TABLE "Booking"
    ADD CONSTRAINT no_overlap
    EXCLUDE USING gist (
      "stylistId" WITH =,
      tsrange("startsAt", "blockedUntil", '[)') WITH &&
    ) WHERE (status IN ('PENDING', 'CONFIRMED', 'IN_PROGRESS'));
  `);
  console.log('no_overlap constraint ensured');
} finally {
  await prisma.$disconnect();
}
