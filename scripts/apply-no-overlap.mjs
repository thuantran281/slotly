import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

try {
  await prisma.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS btree_gist;`);
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'no_overlap'
      ) THEN
        ALTER TABLE "Booking"
        ADD CONSTRAINT no_overlap
        EXCLUDE USING gist (
          "stylistId" WITH =,
          tsrange("startsAt", "blockedUntil", '[)') WITH &&
        ) WHERE (status IN ('PENDING', 'CONFIRMED'));
      END IF;
    END $$;
  `);
  console.log("no_overlap constraint ensured");
} finally {
  await prisma.$disconnect();
}
