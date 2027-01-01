import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { DateTime } from 'luxon';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;

const TZ = 'America/New_York';

// Ensure modules that create the app Prisma singleton connect to the test DB.
if (TEST_DATABASE_URL) {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
}

function makePrisma() {
  return new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
}

async function resetDb(prisma: PrismaClient) {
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
}

describeIntegration('public booking creation (integration)', () => {
  const prisma = makePrisma();
  const previousDatabaseUrl = process.env.DATABASE_URL;

  let business: { id: string; slug: string };
  let stylist: { id: string };
  let stylistTwo: { id: string };
  let service: { id: string; durationMin: number; bufferAfterMin: number };
  let rule: { weekday: number; startTime: string; endTime: string };
  let getAvailableSlots: typeof import('../../src/lib/slots').getAvailableSlots;
  let createPublicBooking: typeof import('../../src/server/bookings').createPublicBooking;
  let getAvailability: typeof import('../../src/server/availability').getAvailability;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    ({ getAvailableSlots } = await import('../../src/lib/slots'));
    ({ createPublicBooking } = await import('../../src/server/bookings'));
    ({ getAvailability } = await import('../../src/server/availability'));
    await resetDb(prisma);

    business = await prisma.business.create({
      data: { name: 'Test Salon', slug: 'test-salon', timezone: TZ },
      select: { id: true, slug: true },
    });

    stylist = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Taylor', color: '#111827' },
      select: { id: true },
    });

    stylistTwo = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Riley', color: '#2563eb' },
      select: { id: true },
    });

    service = await prisma.service.create({
      data: {
        businessId: business.id,
        name: 'Haircut',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 3500,
      },
      select: { id: true, durationMin: true, bufferAfterMin: true },
    });

    await prisma.stylistService.createMany({
      data: [
        { stylistId: stylist.id, serviceId: service.id },
        { stylistId: stylistTwo.id, serviceId: service.id },
      ],
    });

    rule = await prisma.availabilityRule.create({
      data: {
        stylistId: stylist.id,
        weekday: 1,
        startTime: '09:00',
        endTime: '17:00',
      },
      select: { weekday: true, startTime: true, endTime: true },
    });

    await prisma.availabilityRule.create({
      data: {
        stylistId: stylistTwo.id,
        weekday: 1,
        startTime: '09:00',
        endTime: '17:00',
      },
    });
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
    if (previousDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previousDatabaseUrl;
    }
  });

  it('creates a booking for a valid slot and persists trusted fields', async () => {
    const now = DateTime.fromISO('2026-12-07T08:00:00', {
      zone: TZ,
    }).toJSDate();
    const slots = getAvailableSlots({
      service: {
        durationMin: service.durationMin,
        bufferAfterMin: service.bufferAfterMin,
      },
      rules: [rule],
      bookings: [],
      timeOff: [],
      rangeStart: DateTime.fromISO('2026-12-07T00:00:00', {
        zone: TZ,
      }).toJSDate(),
      rangeEnd: DateTime.fromISO('2026-12-08T00:00:00', {
        zone: TZ,
      }).toJSDate(),
      now,
      timezone: TZ,
    });

    const slot = slots[0];
    expect(slot).toBeDefined();

    const result = await createPublicBooking(
      business.slug,
      {
        stylistId: stylist.id,
        serviceId: service.id,
        startsAt: slot.startsAt,
        customer: {
          name: 'Test Customer',
          email: 'test.customer@example.com',
          phone: '555-0100',
        },
        notes: 'integration test',
      },
      now,
    );

    expect(result.booking.status).toBe('CONFIRMED');
    expect(result.booking.cancelToken).toBeTruthy();
    expect(result.booking.managePath).toBe(`/b/${result.booking.cancelToken}`);
    expect(result.booking.startsAt).toBe(slot.startsAt.toISOString());
    expect(result.booking.endsAt).toBe(slot.endsAt.toISOString());
    expect(result.booking.blockedUntil).toBe(slot.blockedUntil.toISOString());

    const stored = await prisma.booking.findUnique({
      where: { id: result.booking.id },
      include: { customer: true },
    });
    expect(stored).not.toBeNull();
    expect(stored?.customer.email).toBe('test.customer@example.com');
    expect(stored?.notes).toBe('integration test');

    // The service only writes the outbox row; the route handler kicks delivery
    // after the response, so the booking transaction never waits on Resend.
    const queued = await prisma.emailOutbox.findMany({
      where: { bookingId: result.booking.id },
      select: { kind: true, status: true },
    });
    expect(queued).toEqual([
      { kind: 'booking confirmation', status: 'PENDING' },
    ]);
  });

  it("aggregates slots and assigns a free stylist when 'any' is requested", async () => {
    const day = '2026-12-21'; // Monday
    const now = DateTime.fromISO(`${day}T08:00:00`, { zone: TZ }).toJSDate();
    const from = DateTime.fromISO(day, { zone: TZ }).startOf('day').toJSDate();
    const to = DateTime.fromISO(day, { zone: TZ })
      .plus({ days: 1 })
      .startOf('day')
      .toJSDate();
    const target = DateTime.fromISO(`${day}T10:00:00`, { zone: TZ }).toJSDate();

    // Taylor takes 10:00, so the aggregated list must still offer it via Riley.
    await createPublicBooking(
      business.slug,
      {
        stylistId: stylist.id,
        serviceId: service.id,
        startsAt: target,
        customer: {
          name: 'First',
          email: 'first.any@example.com',
          phone: undefined,
        },
        notes: undefined,
      },
      now,
    );

    const availability = await getAvailability({
      slug: business.slug,
      stylistId: 'any',
      serviceId: service.id,
      from,
      to,
      now,
    });
    expect(availability?.slots).toContain(target.toISOString());

    const result = await createPublicBooking(
      business.slug,
      {
        stylistId: 'any',
        serviceId: service.id,
        startsAt: target,
        customer: {
          name: 'Second',
          email: 'second.any@example.com',
          phone: undefined,
        },
        notes: undefined,
      },
      now,
    );

    expect(result.stylist.id).toBe(stylistTwo.id);
    expect(result.stylist.name).toBe('Riley');
    expect(result.booking.startsAt).toBe(target.toISOString());
  });

  it('rejects two parallel creates for the same slot with one 201-equivalent and one 409', async () => {
    const now = DateTime.fromISO('2026-12-14T08:00:00', {
      zone: TZ,
    }).toJSDate();
    const slots = getAvailableSlots({
      service: {
        durationMin: service.durationMin,
        bufferAfterMin: service.bufferAfterMin,
      },
      rules: [rule],
      bookings: [],
      timeOff: [],
      rangeStart: DateTime.fromISO('2026-12-14T00:00:00', {
        zone: TZ,
      }).toJSDate(),
      rangeEnd: DateTime.fromISO('2026-12-15T00:00:00', {
        zone: TZ,
      }).toJSDate(),
      now,
      timezone: TZ,
    });

    const slot = slots[4];
    expect(slot).toBeDefined();

    const makeInput = (email: string) => ({
      stylistId: stylist.id,
      serviceId: service.id,
      startsAt: slot.startsAt,
      customer: {
        name: `Customer ${email}`,
        email,
        phone: '555-0101',
      },
      notes: undefined,
    });

    const [a, b] = await Promise.allSettled([
      createPublicBooking(business.slug, makeInput('race-a@example.com'), now),
      createPublicBooking(business.slug, makeInput('race-b@example.com'), now),
    ]);

    const results = [a, b];
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const reason = (rejected[0] as PromiseRejectedResult).reason as {
      status?: number;
      message?: string;
    };
    expect(reason.status).toBe(409);
    expect(reason.message).toMatch(/slot no longer available/i);

    const count = await prisma.booking.count({
      where: {
        stylistId: stylist.id,
        startsAt: slot.startsAt,
        status: { in: ['PENDING', 'CONFIRMED'] },
      },
    });
    expect(count).toBe(1);
  });
});
