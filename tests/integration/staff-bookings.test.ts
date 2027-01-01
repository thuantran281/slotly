import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient, Role } from '@prisma/client';
import { DateTime } from 'luxon';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;
const TZ = 'America/New_York';

if (TEST_DATABASE_URL) process.env.DATABASE_URL = TEST_DATABASE_URL;

function makePrisma() {
  return new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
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

const localOn = (day: string, hour: number, minute = 0) =>
  DateTime.fromISO(
    `${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00`,
    { zone: TZ },
  ).toJSDate();

const local = (hour: number) => localOn('2027-01-04', hour);

const NOW_INSIDE_CUTOFF = local(9);
const NOW_AFTER_START = new Date(local(10).getTime() + 30 * 60_000);
const TARGET = local(13);
const CONFLICT_TARGET = local(14);

describeIntegration('staff booking override (integration)', () => {
  const prisma = makePrisma();
  const prevDb = process.env.DATABASE_URL;

  let cancelStaffBooking: typeof import('../../src/server/staff-bookings').cancelStaffBooking;
  let rescheduleStaffBooking: typeof import('../../src/server/staff-bookings').rescheduleStaffBooking;
  let listStaffRescheduleSlots: typeof import('../../src/server/staff-bookings').listStaffRescheduleSlots;
  let cancelBookingByToken: typeof import('../../src/server/manage-booking').cancelBookingByToken;
  let rescheduleBookingByToken: typeof import('../../src/server/manage-booking').rescheduleBookingByToken;

  type Fixture = Awaited<ReturnType<typeof seedFixture>>;
  let fixture: Fixture;

  function ownerSession(f: Fixture) {
    return {
      id: f.owner.id,
      email: f.owner.email,
      name: f.owner.name,
      role: 'OWNER' as const,
      businessId: f.business.id,
      stylistId: null,
      sessionVersion: 0,
    };
  }

  function stylistSession(f: Fixture) {
    return {
      id: f.mayaUser.id,
      email: f.mayaUser.email,
      name: f.mayaUser.name,
      role: 'STYLIST' as const,
      businessId: f.business.id,
      stylistId: f.stylistMaya.id,
      sessionVersion: 0,
    };
  }

  async function seedFixture() {
    await resetDb(prisma);
    const business = await prisma.business.create({
      data: { name: 'Test Salon', slug: 'staff-override-salon', timezone: TZ },
      select: { id: true },
    });
    const stylistMaya = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Maya', color: '#e11d48' },
      select: { id: true },
    });
    const stylistJordan = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Jordan', color: '#2563eb' },
      select: { id: true },
    });
    await prisma.availabilityRule.createMany({
      data: [stylistMaya.id, stylistJordan.id].flatMap((stylistId) =>
        [1, 2, 3, 4, 5].map((weekday) => ({
          stylistId,
          weekday,
          startTime: '09:00',
          endTime: '17:00',
        })),
      ),
    });
    const service = await prisma.service.create({
      data: {
        businessId: business.id,
        name: 'Haircut',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 3500,
      },
      select: { id: true },
    });
    await prisma.stylistService.createMany({
      data: [
        { stylistId: stylistMaya.id, serviceId: service.id },
        { stylistId: stylistJordan.id, serviceId: service.id },
      ],
    });
    const owner = await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'owner@test.com',
        passwordHash: 'hash',
        name: 'Owner',
        role: Role.OWNER,
      },
      select: { id: true, email: true, name: true },
    });
    const mayaUser = await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'maya@test.com',
        passwordHash: 'hash',
        name: 'Maya',
        role: Role.STYLIST,
        stylistId: stylistMaya.id,
      },
      select: { id: true, email: true, name: true },
    });
    await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'jordan@test.com',
        passwordHash: 'hash',
        name: 'Jordan',
        role: Role.STYLIST,
        stylistId: stylistJordan.id,
      },
    });
    const customer = await prisma.customer.create({
      data: {
        businessId: business.id,
        email: 'customer@test.com',
        name: 'Test Customer',
      },
      select: { id: true },
    });

    async function makeBooking(
      stylistId: string,
      cancelToken: string,
      hour: number,
    ) {
      const startsAt = local(hour);
      const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
      const blockedUntil = new Date(endsAt.getTime() + 10 * 60_000);
      return prisma.booking.create({
        data: {
          businessId: business.id,
          stylistId,
          serviceId: service.id,
          customerId: customer.id,
          startsAt,
          endsAt,
          blockedUntil,
          status: 'CONFIRMED',
          cancelToken,
        },
        select: { id: true, cancelToken: true, startsAt: true },
      });
    }

    const bookingMaya = await makeBooking(stylistMaya.id, 'tok-maya', 10);
    const bookingJordan = await makeBooking(stylistJordan.id, 'tok-jordan', 11);
    const bookingConflict = await makeBooking(
      stylistMaya.id,
      'tok-conflict',
      14,
    );

    return {
      business,
      owner,
      mayaUser,
      stylistMaya,
      stylistJordan,
      bookingMaya,
      bookingJordan,
      bookingConflict,
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    ({ cancelStaffBooking, rescheduleStaffBooking, listStaffRescheduleSlots } =
      await import('../../src/server/staff-bookings'));
    ({ cancelBookingByToken, rescheduleBookingByToken } =
      await import('../../src/server/manage-booking'));
  });

  beforeEach(async () => {
    fixture = await seedFixture();
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  });

  it('owner cancels inside the 24h cutoff with audit fields and queued emails', async () => {
    const result = await cancelStaffBooking(
      ownerSession(fixture),
      fixture.bookingMaya.id,
      NOW_INSIDE_CUTOFF,
    );

    expect(result).toMatchObject({
      status: 'CANCELLED',
      cancelledByUserId: fixture.owner.id,
      cancelledAt: NOW_INSIDE_CUTOFF.toISOString(),
    });

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingMaya.id },
      select: { status: true, cancelledAt: true, cancelledByUserId: true },
    });
    expect(stored.status).toBe('CANCELLED');
    expect(stored.cancelledAt?.toISOString()).toBe(
      NOW_INSIDE_CUTOFF.toISOString(),
    );
    expect(stored.cancelledByUserId).toBe(fixture.owner.id);

    const queued = await prisma.emailOutbox.findMany({
      where: { bookingId: fixture.bookingMaya.id },
      select: { kind: true, status: true, to: true },
      orderBy: { kind: 'asc' },
    });
    expect(queued).toEqual([
      {
        kind: 'booking cancellation',
        status: 'PENDING',
        to: ['customer@test.com'],
      },
      {
        kind: 'staff cancellation',
        status: 'PENDING',
        to: ['owner@test.com', 'maya@test.com'],
      },
    ]);
  });

  it('lets a stylist cancel only their own booking and the owner cancel any', async () => {
    await expect(
      cancelStaffBooking(
        stylistSession(fixture),
        fixture.bookingJordan.id,
        NOW_INSIDE_CUTOFF,
      ),
    ).rejects.toMatchObject({ status: 403 });

    const own = await cancelStaffBooking(
      stylistSession(fixture),
      fixture.bookingMaya.id,
      NOW_INSIDE_CUTOFF,
    );
    expect(own.status).toBe('CANCELLED');

    const owners = await cancelStaffBooking(
      ownerSession(fixture),
      fixture.bookingJordan.id,
      NOW_INSIDE_CUTOFF,
    );
    expect(owners.status).toBe('CANCELLED');
  });

  it('reschedules inside the 24h cutoff through the slot check and queues emails', async () => {
    const previous = fixture.bookingMaya.startsAt;
    const result = await rescheduleStaffBooking(
      ownerSession(fixture),
      fixture.bookingMaya.id,
      TARGET,
      NOW_INSIDE_CUTOFF,
    );

    const expectedEnd = new Date(TARGET.getTime() + 30 * 60_000);
    const expectedBlocked = new Date(expectedEnd.getTime() + 10 * 60_000);
    expect(result).toMatchObject({
      status: 'CONFIRMED',
      startsAt: TARGET.toISOString(),
      endsAt: expectedEnd.toISOString(),
      rescheduledAt: NOW_INSIDE_CUTOFF.toISOString(),
      rescheduledByUserId: fixture.owner.id,
      rescheduledFrom: previous.toISOString(),
    });

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingMaya.id },
      select: {
        startsAt: true,
        endsAt: true,
        blockedUntil: true,
        rescheduledAt: true,
        rescheduledByUserId: true,
        rescheduledFrom: true,
      },
    });
    expect(stored.startsAt.toISOString()).toBe(TARGET.toISOString());
    expect(stored.endsAt.toISOString()).toBe(expectedEnd.toISOString());
    expect(stored.blockedUntil.toISOString()).toBe(
      expectedBlocked.toISOString(),
    );
    expect(stored.rescheduledAt?.toISOString()).toBe(
      NOW_INSIDE_CUTOFF.toISOString(),
    );
    expect(stored.rescheduledByUserId).toBe(fixture.owner.id);
    expect(stored.rescheduledFrom?.toISOString()).toBe(previous.toISOString());

    const queued = await prisma.emailOutbox.findMany({
      where: { bookingId: fixture.bookingMaya.id },
      select: { kind: true, status: true },
      orderBy: { kind: 'asc' },
    });
    expect(queued).toEqual([
      { kind: 'booking reschedule', status: 'PENDING' },
      { kind: 'staff reschedule', status: 'PENDING' },
    ]);
  });

  it('rejects a conflicting reschedule without moving or notifying', async () => {
    const before = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingMaya.id },
      select: { startsAt: true },
    });

    await expect(
      rescheduleStaffBooking(
        ownerSession(fixture),
        fixture.bookingMaya.id,
        CONFLICT_TARGET,
        NOW_INSIDE_CUTOFF,
      ),
    ).rejects.toMatchObject({ status: 409 });

    const after = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingMaya.id },
      select: { startsAt: true, rescheduledAt: true },
    });
    expect(after.startsAt.toISOString()).toBe(before.startsAt.toISOString());
    expect(after.rescheduledAt).toBeNull();

    const outboxCount = await prisma.emailOutbox.count({
      where: { bookingId: fixture.bookingMaya.id },
    });
    expect(outboxCount).toBe(0);
  });

  it('enforces permissions and the started-booking guard for reschedules', async () => {
    await expect(
      rescheduleStaffBooking(
        stylistSession(fixture),
        fixture.bookingJordan.id,
        TARGET,
        NOW_INSIDE_CUTOFF,
      ),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      rescheduleStaffBooking(
        ownerSession(fixture),
        fixture.bookingMaya.id,
        TARGET,
        NOW_AFTER_START,
      ),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      cancelStaffBooking(
        ownerSession(fixture),
        fixture.bookingMaya.id,
        NOW_AFTER_START,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('keeps the customer 24h cutoff unchanged', async () => {
    await expect(
      cancelBookingByToken(fixture.bookingMaya.cancelToken, NOW_INSIDE_CUTOFF),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      rescheduleBookingByToken(
        fixture.bookingMaya.cancelToken,
        TARGET,
        NOW_INSIDE_CUTOFF,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('clears the staff actor when a customer reschedules afterwards', async () => {
    const staffNow = localOn('2027-01-03', 9);
    const staffTarget = local(13);
    const staffMove = await rescheduleStaffBooking(
      ownerSession(fixture),
      fixture.bookingMaya.id,
      staffTarget,
      staffNow,
    );
    expect(staffMove.rescheduledByUserId).toBe(fixture.owner.id);

    const customerNow = localOn('2027-01-03', 10);
    const customerTarget = localOn('2027-01-05', 13);
    await rescheduleBookingByToken(
      fixture.bookingMaya.cancelToken,
      customerTarget,
      customerNow,
    );

    const stored = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingMaya.id },
      select: {
        startsAt: true,
        rescheduledAt: true,
        rescheduledByUserId: true,
        rescheduledFrom: true,
      },
    });
    expect(stored.startsAt.toISOString()).toBe(customerTarget.toISOString());
    expect(stored.rescheduledAt?.toISOString()).toBe(customerNow.toISOString());
    expect(stored.rescheduledByUserId).toBeNull();
    expect(stored.rescheduledFrom?.toISOString()).toBe(
      staffTarget.toISOString(),
    );
  });

  it('includes staff reschedule slots whose target overlaps the old booking', async () => {
    const earlyNow = local(8);
    const from = local(0);
    const to = localOn('2027-01-05', 0);
    const overlappingTarget = localOn('2027-01-04', 10, 30);

    const slots = await listStaffRescheduleSlots(
      ownerSession(fixture),
      fixture.bookingMaya.id,
      { from, to, now: earlyNow },
    );
    expect(slots).toContain(overlappingTarget.toISOString());

    await expect(
      listStaffRescheduleSlots(
        stylistSession(fixture),
        fixture.bookingJordan.id,
        { from, to, now: earlyNow },
      ),
    ).rejects.toMatchObject({ status: 403 });

    const moved = await rescheduleStaffBooking(
      ownerSession(fixture),
      fixture.bookingMaya.id,
      overlappingTarget,
      earlyNow,
    );
    expect(moved.startsAt).toBe(overlappingTarget.toISOString());
  });
});
