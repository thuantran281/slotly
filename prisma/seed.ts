import { PrismaClient, Role, BookingStatus } from '@prisma/client';
import { DateTime } from 'luxon';
import { randomUUID } from 'node:crypto';
import { checkSeedTarget } from '../src/lib/seed-guard';
import { resolveSeedStaffPassword } from '../src/lib/seed-credentials';

const prisma = new PrismaClient();
const TZ = 'America/New_York';
// Salon hours in the business timezone. Availability rules and the seeded
// bookings both stay inside this window, so the demo never shows a midnight or
// late-evening appointment.
const OPEN_TIME = '09:00';
const CLOSE_TIME = '16:00';

function minutesOfDay(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function formatClock(minutes: number): string {
  const hours24 = Math.floor(minutes / 60);
  const minutesPart = minutes % 60;
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const suffix = hours24 < 12 ? 'AM' : 'PM';
  return `${hours12}:${String(minutesPart).padStart(2, '0')} ${suffix}`;
}

async function main() {
  const guard = checkSeedTarget({
    databaseUrl: process.env.DATABASE_URL,
    nodeEnv: process.env.NODE_ENV,
    allowDestructive: process.env.SEED_ALLOW_DESTRUCTIVE,
    deployed: Boolean(process.env.VERCEL),
  });
  if (!guard.allowed) {
    throw new Error(guard.message);
  }
  console.warn(guard.message);

  const passwordDecision = resolveSeedStaffPassword({
    databaseUrl: process.env.DATABASE_URL,
    envPassword: process.env.SEED_STAFF_PASSWORD,
  });
  if (!passwordDecision.allowed) {
    throw new Error(passwordDecision.message);
  }
  const staffPassword = passwordDecision.password;

  // Seed assumes a disposable database. Clear in dependency order.
  await prisma.rateLimitBucket.deleteMany();
  await prisma.emailOutbox.deleteMany();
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
    data: { name: 'Fade & Co.', slug: 'fade-and-co', timezone: TZ },
  });

  const bcrypt = await import('bcryptjs');
  const ownerHash = await bcrypt.hash(staffPassword, 10);
  await prisma.user.create({
    data: {
      businessId: business.id,
      email: 'owner@fadeandco.test',
      passwordHash: ownerHash,
      name: 'Sam Owner',
      role: Role.OWNER,
    },
  });

  const stylists = [];
  for (const data of [
    { name: 'Maya', color: '#e11d48', email: 'maya@fadeandco.test' },
    { name: 'Jordan', color: '#2563eb', email: 'jordan@fadeandco.test' },
    { name: 'Alex', color: '#059669', email: 'alex@fadeandco.test' },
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
    { name: 'Haircut', durationMin: 30, bufferAfterMin: 10, priceCents: 3500 },
    {
      name: 'Beard Trim',
      durationMin: 15,
      bufferAfterMin: 5,
      priceCents: 2000,
    },
    { name: 'Color', durationMin: 90, bufferAfterMin: 15, priceCents: 12000 },
    { name: 'Kids Cut', durationMin: 20, bufferAfterMin: 5, priceCents: 2500 },
    { name: 'Blowout', durationMin: 45, bufferAfterMin: 10, priceCents: 5000 },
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

    // Monday (1) through Friday (5), salon hours.
    for (let weekday = 1; weekday <= 5; weekday += 1) {
      await prisma.availabilityRule.create({
        data: {
          stylistId: stylist.id,
          weekday,
          startTime: OPEN_TIME,
          endTime: CLOSE_TIME,
        },
      });
    }
  }

  const target = DateTime.now().setZone(TZ).plus({ days: 3 });
  await prisma.timeOff.create({
    data: {
      stylistId: stylists[2].id,
      startsAt: target
        .set({ hour: 12, minute: 0, second: 0, millisecond: 0 })
        .toJSDate(),
      endsAt: target
        .set({ hour: 14, minute: 0, second: 0, millisecond: 0 })
        .toJSDate(),
      reason: 'Training',
    },
  });

  const customers = [];
  for (const data of [
    {
      name: 'Marcus Reed',
      email: 'marcus.reed@example.com',
      phone: '555-0101',
    },
    { name: 'Priya Shah', email: 'priya.shah@example.com', phone: '555-0102' },
    { name: 'Tom Becker', email: 'tom.becker@example.com', phone: '555-0103' },
    {
      name: 'Elena Ortiz',
      email: 'elena.ortiz@example.com',
      phone: '555-0104',
    },
    { name: 'Dev Patel', email: 'dev.patel@example.com', phone: '555-0105' },
    {
      name: 'Nina Hoffman',
      email: 'nina.hoffman@example.com',
      phone: '555-0106',
    },
  ]) {
    customers.push(
      await prisma.customer.create({
        data: { businessId: business.id, ...data },
      }),
    );
  }

  const now = DateTime.now().setZone(TZ);
  // Anchor on this week's Sunday so the demo always lines up with the
  // dashboard's default week (Sunday through Saturday). Offsets below are
  // relative to that Sunday: 1 = Monday, 5 = Friday, 8 = next Monday.
  const weekStart = now.startOf('day').minus({ days: now.weekday % 7 });

  // Replace the demo day's normal bookings with two live appointments so the
  // dashboard always has something to operate: one in progress and one the
  // staff can start. Use today on weekdays, otherwise that week's Friday.
  const demoDayOffset = now.weekday <= 5 ? now.weekday % 7 : 5;
  const demoDay = weekStart.plus({ days: demoDayOffset });

  type BookingSeed = {
    dayOffset: number;
    // Salon-local clock time; Prisma serializes the resulting instant as UTC.
    hour: number;
    minute: number;
    stylist: number;
    service: number;
    customer: number;
    status?: BookingStatus;
    notes?: string;
  };

  // A believable salon week: last week is history, this week mixes finished and
  // upcoming appointments, and next Monday is booked. Times never overlap per
  // stylist, so the `no_overlap` constraint holds even with buffers included.
  const bookingSeeds: BookingSeed[] = [
    // Last week — always in the past, so every terminal status is represented.
    { dayOffset: -6, hour: 10, minute: 0, stylist: 0, service: 0, customer: 0 },
    { dayOffset: -5, hour: 11, minute: 0, stylist: 1, service: 2, customer: 1 },
    {
      dayOffset: -4,
      hour: 13,
      minute: 0,
      stylist: 2,
      service: 1,
      customer: 2,
      status: BookingStatus.NO_SHOW,
    },
    {
      dayOffset: -3,
      hour: 14,
      minute: 30,
      stylist: 0,
      service: 4,
      customer: 3,
    },
    {
      dayOffset: -2,
      hour: 9,
      minute: 30,
      stylist: 1,
      service: 0,
      customer: 4,
      status: BookingStatus.CANCELLED,
    },
    // This week.
    { dayOffset: 1, hour: 9, minute: 0, stylist: 0, service: 0, customer: 0 },
    { dayOffset: 1, hour: 11, minute: 0, stylist: 1, service: 2, customer: 1 },
    { dayOffset: 1, hour: 14, minute: 30, stylist: 2, service: 1, customer: 2 },
    { dayOffset: 2, hour: 10, minute: 0, stylist: 0, service: 4, customer: 3 },
    { dayOffset: 2, hour: 12, minute: 0, stylist: 1, service: 0, customer: 4 },
    {
      dayOffset: 2,
      hour: 15,
      minute: 0,
      stylist: 2,
      service: 3,
      customer: 1,
      notes: 'Twin boys — keep it short.',
    },
    {
      dayOffset: 3,
      hour: 9,
      minute: 30,
      stylist: 0,
      service: 0,
      customer: 5,
      notes: 'Allergic to coconut-based products.',
    },
    { dayOffset: 3, hour: 11, minute: 30, stylist: 1, service: 4, customer: 0 },
    {
      dayOffset: 3,
      hour: 13,
      minute: 0,
      stylist: 2,
      service: 2,
      customer: 3,
      notes: 'Going lighter for the holidays; patch test on file.',
    },
    { dayOffset: 4, hour: 10, minute: 0, stylist: 0, service: 2, customer: 2 },
    { dayOffset: 4, hour: 14, minute: 0, stylist: 1, service: 1, customer: 4 },
    { dayOffset: 5, hour: 9, minute: 0, stylist: 0, service: 0, customer: 1 },
    { dayOffset: 5, hour: 10, minute: 30, stylist: 2, service: 4, customer: 5 },
    { dayOffset: 5, hour: 13, minute: 0, stylist: 1, service: 0, customer: 3 },
    // Next Monday.
    { dayOffset: 8, hour: 10, minute: 0, stylist: 0, service: 0, customer: 0 },
    { dayOffset: 8, hour: 11, minute: 0, stylist: 1, service: 2, customer: 5 },
    {
      dayOffset: 8,
      hour: 15,
      minute: 30,
      stylist: 2,
      service: 1,
      customer: 2,
      notes: 'Prefers a straight-razor finish.',
    },
  ];

  let earliestStartMinutes = Number.POSITIVE_INFINITY;
  let latestEndMinutes = 0;
  let createdBookings = 0;

  for (const seed of bookingSeeds) {
    // The demo day is replaced by the two live appointments created below.
    if (seed.dayOffset === demoDayOffset) continue;

    const service = services[seed.service];
    const startsAt = weekStart.plus({ days: seed.dayOffset }).set({
      hour: seed.hour,
      minute: seed.minute,
      second: 0,
      millisecond: 0,
    });
    const endsAt = startsAt.plus({ minutes: service.durationMin });
    const blockedUntil = endsAt.plus({ minutes: service.bufferAfterMin });
    const isPast = endsAt.toMillis() < now.toMillis();
    const isUnderway = startsAt.toMillis() <= now.toMillis() && !isPast;

    // Keep every demo appointment inside salon hours, including its buffer.
    const startMinutes = startsAt.hour * 60 + startsAt.minute;
    const endMinutes = blockedUntil.hour * 60 + blockedUntil.minute;
    if (
      !blockedUntil.hasSame(startsAt, 'day') ||
      startMinutes < minutesOfDay(OPEN_TIME) ||
      endMinutes > minutesOfDay(CLOSE_TIME)
    ) {
      throw new Error(
        `Seeded booking for ${customers[seed.customer].name} falls outside ${OPEN_TIME}-${CLOSE_TIME} ${TZ}`,
      );
    }
    earliestStartMinutes = Math.min(earliestStartMinutes, startMinutes);
    latestEndMinutes = Math.max(latestEndMinutes, endMinutes);

    // A future appointment cannot be a no-show yet; cancelling ahead of time is
    // normal, so that status is kept as-is. An appointment that is happening
    // right now is shown as IN_PROGRESS.
    let status: BookingStatus = isPast
      ? BookingStatus.COMPLETED
      : isUnderway
        ? BookingStatus.IN_PROGRESS
        : BookingStatus.CONFIRMED;
    if (seed.status === BookingStatus.NO_SHOW && isPast) {
      status = BookingStatus.NO_SHOW;
    } else if (seed.status === BookingStatus.CANCELLED) {
      status = BookingStatus.CANCELLED;
    }

    await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylists[seed.stylist].id,
        serviceId: service.id,
        customerId: customers[seed.customer].id,
        startsAt: startsAt.toJSDate(),
        endsAt: endsAt.toJSDate(),
        blockedUntil: blockedUntil.toJSDate(),
        status,
        cancelToken: randomUUID(),
        notes: seed.notes,
        createdAt: startsAt.minus({ days: 3, hours: 2 }).toJSDate(),
        cancelledAt:
          status === BookingStatus.CANCELLED
            ? startsAt.minus({ hours: 20 }).toJSDate()
            : null,
      },
    });
    createdBookings += 1;
  }

  // Two live demo appointments on the demo day. Both are forced to the status
  // that exposes the dashboard actions, so the demo is useful even when it is
  // opened outside salon hours or days after seeding.
  const open = demoDay.set({ hour: 9, minute: 0, second: 0, millisecond: 0 });
  const close = demoDay.set({ hour: 16, minute: 0, second: 0, millisecond: 0 });
  const blowout = services[4]; // 45 min + 10 buffer
  const beardTrim = services[1]; // 15 min + 5 buffer
  const latestBlowout = close.minus({
    minutes: blowout.durationMin + blowout.bufferAfterMin,
  });
  const latestBeard = close.minus({
    minutes: beardTrim.durationMin + beardTrim.bufferAfterMin,
  });

  function demoStart(candidate: DateTime, latest: DateTime): DateTime {
    const bounded =
      candidate < open ? open : candidate > latest ? latest : candidate;
    return bounded.set({
      minute: Math.floor(bounded.minute / 5) * 5,
      second: 0,
      millisecond: 0,
    });
  }

  const isDemoToday = demoDay.hasSame(now, 'day');
  const liveAppointments = [
    {
      stylist: 0,
      service: blowout,
      customer: 0,
      startsAt: isDemoToday
        ? demoStart(now.minus({ minutes: 15 }), latestBlowout)
        : demoDay.set({ hour: 14, minute: 0, second: 0, millisecond: 0 }),
      status: BookingStatus.IN_PROGRESS,
      notes: 'Walk-in — running slightly late.',
    },
    {
      stylist: 1,
      service: beardTrim,
      customer: 1,
      startsAt: isDemoToday
        ? demoStart(now.minus({ minutes: 5 }), latestBeard)
        : demoDay.set({ hour: 15, minute: 0, second: 0, millisecond: 0 }),
      status: BookingStatus.CONFIRMED,
      notes: undefined,
    },
  ];

  for (const appointment of liveAppointments) {
    const startsAt = appointment.startsAt;
    const endsAt = startsAt.plus({ minutes: appointment.service.durationMin });
    const blockedUntil = endsAt.plus({
      minutes: appointment.service.bufferAfterMin,
    });
    const startMinutes = startsAt.hour * 60 + startsAt.minute;
    const endMinutes = blockedUntil.hour * 60 + blockedUntil.minute;
    earliestStartMinutes = Math.min(earliestStartMinutes, startMinutes);
    latestEndMinutes = Math.max(latestEndMinutes, endMinutes);

    await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylists[appointment.stylist].id,
        serviceId: appointment.service.id,
        customerId: customers[appointment.customer].id,
        startsAt: startsAt.toJSDate(),
        endsAt: endsAt.toJSDate(),
        blockedUntil: blockedUntil.toJSDate(),
        status: appointment.status,
        cancelToken: randomUUID(),
        notes: appointment.notes,
        createdAt: startsAt.minus({ days: 2, hours: 2 }).toJSDate(),
      },
    });
    createdBookings += 1;
  }

  const bookingWindow = Number.isFinite(earliestStartMinutes)
    ? ` (${formatClock(earliestStartMinutes)}-${formatClock(latestEndMinutes)} ${TZ})`
    : '';

  console.log(
    `Seeded ${business.name}: ${stylists.length} stylists, ${services.length} services, ${customers.length} customers, ${createdBookings} bookings${bookingWindow}.`,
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
