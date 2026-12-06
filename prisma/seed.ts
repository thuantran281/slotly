import { PrismaClient, Role, BookingStatus } from "@prisma/client";
import { DateTime } from "luxon";
import { randomUUID } from "node:crypto";
import { checkSeedTarget } from "../src/lib/seed-guard";

const prisma = new PrismaClient();
const TZ = "America/New_York";

async function main() {
  const guard = checkSeedTarget({
    databaseUrl: process.env.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    allowDestructive: process.env.SEED_ALLOW_DESTRUCTIVE,
  });
  if (!guard.allowed) {
    throw new Error(guard.message);
  }
  console.warn(guard.message);

  // Seed assumes a disposable database. Clear in dependency order.
  await prisma.rateLimitBucket.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.timeOff.deleteMany();
  await prisma.availabilityRule.deleteMany();
  await prisma.stylistService.deleteMany();
  await prisma.service.deleteMany();
  await prisma.stylist.deleteMany();
  await prisma.user.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.business.deleteMany();

  const business = await prisma.business.create({
    data: { name: "Fade & Co.", slug: "fade-and-co", timezone: TZ },
  });

  const bcrypt = await import("bcryptjs");
  const ownerHash = await bcrypt.hash("password123", 10);
  await prisma.user.create({
    data: {
      businessId: business.id,
      email: "owner@fadeandco.test",
      passwordHash: ownerHash,
      name: "Sam Owner",
      role: Role.OWNER,
    },
  });

  const stylists = [];
  for (const data of [
    { name: "Maya", color: "#e11d48", email: "maya@fadeandco.test" },
    { name: "Jordan", color: "#2563eb", email: "jordan@fadeandco.test" },
    { name: "Alex", color: "#059669", email: "alex@fadeandco.test" },
  ]) {
    const stylist = await prisma.stylist.create({
      data: { businessId: business.id, name: data.name, color: data.color },
    });
    stylists.push(stylist);
    await prisma.user.create({
      data: {
        businessId: business.id,
        email: data.email,
        passwordHash: ownerHash,
        name: data.name,
        role: Role.STYLIST,
        stylistId: stylist.id,
      },
    });
  }

  const services = [];
  for (const data of [
    { name: "Haircut", durationMin: 30, bufferAfterMin: 10, priceCents: 3500 },
    { name: "Beard Trim", durationMin: 15, bufferAfterMin: 5, priceCents: 2000 },
    { name: "Color", durationMin: 90, bufferAfterMin: 15, priceCents: 12000 },
    { name: "Kids Cut", durationMin: 20, bufferAfterMin: 5, priceCents: 2500 },
    { name: "Blowout", durationMin: 45, bufferAfterMin: 10, priceCents: 5000 },
  ]) {
    services.push(
      await prisma.service.create({
        data: { businessId: business.id, ...data },
      }),
    );
  }

  for (const stylist of stylists) {
    for (const service of services) {
      await prisma.stylistService.create({
        data: { stylistId: stylist.id, serviceId: service.id },
      });
    }

    // Monday (1) through Friday (5), 09:00-17:00 local.
    for (let weekday = 1; weekday <= 5; weekday += 1) {
      await prisma.availabilityRule.create({
        data: { stylistId: stylist.id, weekday, startTime: "09:00", endTime: "17:00" },
      });
    }
  }

  const target = DateTime.now().setZone(TZ).plus({ days: 3 });
  await prisma.timeOff.create({
    data: {
      stylistId: stylists[2].id,
      startsAt: target.set({ hour: 12, minute: 0, second: 0, millisecond: 0 }).toJSDate(),
      endsAt: target.set({ hour: 14, minute: 0, second: 0, millisecond: 0 }).toJSDate(),
      reason: "Training",
    },
  });

  const customer = await prisma.customer.create({
    data: { email: "demo.customer@example.com", name: "Demo Customer", phone: "555-0100" },
  });

  const bookingDay = DateTime.now().setZone(TZ).plus({ days: 1 });
  const haircut = services[0];
  const startsAt = bookingDay.set({ hour: 10, minute: 0, second: 0, millisecond: 0 }).toJSDate();
  const endsAt = new Date(startsAt.getTime() + haircut.durationMin * 60_000);

  await prisma.booking.create({
    data: {
      businessId: business.id,
      stylistId: stylists[0].id,
      serviceId: haircut.id,
      customerId: customer.id,
      startsAt,
      endsAt,
      blockedUntil: new Date(endsAt.getTime() + haircut.bufferAfterMin * 60_000),
      status: BookingStatus.CONFIRMED,
      cancelToken: randomUUID(),
      notes: "Prefers a scissor cut and fragrance-free products.",
    },
  });

  console.log(
    `Seeded ${business.name}: ${stylists.length} stylists, ${services.length} services, 1 booking.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
