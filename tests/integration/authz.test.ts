import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient, Role } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { DateTime } from 'luxon';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;
const TZ = 'America/New_York';

if (TEST_DATABASE_URL) process.env.DATABASE_URL = TEST_DATABASE_URL;

function makePrisma() {
  return new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
}

async function resetDb(prisma: PrismaClient) {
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
}

describeIntegration('staff authz and owner CRUD (integration)', () => {
  const prisma = makePrisma();
  const prevDb = process.env.DATABASE_URL;
  const prevSecret = process.env.SESSION_SECRET;

  let authenticateStaff: typeof import('../../src/server/auth').authenticateStaff;
  let createSessionToken: typeof import('../../src/lib/auth').createSessionToken;
  let readSessionToken: typeof import('../../src/lib/auth').readSessionToken;
  let verifySessionUser: typeof import('../../src/lib/auth').verifySessionUser;
  let listStaffBookings: typeof import('../../src/server/staff-bookings').listStaffBookings;
  let updateStaffBookingStatus: typeof import('../../src/server/staff-bookings').updateStaffBookingStatus;
  let createService: typeof import('../../src/server/services').createService;
  let listServices: typeof import('../../src/server/services').listServices;
  let loginPOST: typeof import('../../src/app/api/auth/login/route').POST;

  let business: { id: string };
  let owner: any;
  let maya: any;
  let jordan: any;
  let stylistMaya: { id: string };
  let stylistJordan: { id: string };
  let service: { id: string };
  let bookingMaya: { id: string };
  let bookingJordan: { id: string };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret-123';
    ({ authenticateStaff } = await import('../../src/server/auth'));
    ({ createSessionToken, readSessionToken, verifySessionUser } =
      await import('../../src/lib/auth'));
    ({ listStaffBookings, updateStaffBookingStatus } =
      await import('../../src/server/staff-bookings'));
    ({ createService, listServices } =
      await import('../../src/server/services'));
    ({ POST: loginPOST } = await import('../../src/app/api/auth/login/route'));

    await resetDb(prisma);
    business = await prisma.business.create({
      data: { name: 'Test Salon', slug: 'test-salon', timezone: TZ },
      select: { id: true },
    });
    const hash = await bcrypt.hash('password123', 10);

    stylistMaya = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Maya', color: '#e11d48' },
      select: { id: true },
    });
    stylistJordan = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Jordan', color: '#2563eb' },
      select: { id: true },
    });

    owner = await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'owner@test.com',
        passwordHash: hash,
        name: 'Owner',
        role: Role.OWNER,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        businessId: true,
        stylistId: true,
        sessionVersion: true,
      },
    });
    maya = await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'maya@test.com',
        passwordHash: hash,
        name: 'Maya',
        role: Role.STYLIST,
        stylistId: stylistMaya.id,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        businessId: true,
        stylistId: true,
        sessionVersion: true,
      },
    });
    jordan = await prisma.user.create({
      data: {
        businessId: business.id,
        email: 'jordan@test.com',
        passwordHash: hash,
        name: 'Jordan',
        role: Role.STYLIST,
        stylistId: stylistJordan.id,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        businessId: true,
        stylistId: true,
        sessionVersion: true,
      },
    });

    service = await prisma.service.create({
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
    const customer = await prisma.customer.create({
      data: { businessId: business.id, email: 'c@test.com', name: 'Cust' },
      select: { id: true },
    });
    const startsAt = DateTime.fromISO('2026-12-07T10:00:00', {
      zone: TZ,
    }).toJSDate();
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    const blockedUntil = new Date(endsAt.getTime() + 10 * 60_000);

    bookingMaya = await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylistMaya.id,
        serviceId: service.id,
        customerId: customer.id,
        startsAt,
        endsAt,
        blockedUntil,
        status: 'CONFIRMED',
        cancelToken: 'tok-maya',
      },
      select: { id: true },
    });
    bookingJordan = await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylistJordan.id,
        serviceId: service.id,
        customerId: customer.id,
        startsAt: new Date(startsAt.getTime() + 60 * 60_000),
        endsAt: new Date(endsAt.getTime() + 60 * 60_000),
        blockedUntil: new Date(blockedUntil.getTime() + 60 * 60_000),
        status: 'CONFIRMED',
        cancelToken: 'tok-jordan',
      },
      select: { id: true },
    });
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
  });

  it('authenticates valid staff and rejects invalid password', async () => {
    const ok = await authenticateStaff('owner@test.com', 'password123');
    expect(ok?.role).toBe('OWNER');
    const bad = await authenticateStaff('owner@test.com', 'wrong');
    expect(bad).toBeNull();
  });

  it('creates and reads session token', async () => {
    const token = await createSessionToken({
      id: owner.id,
      email: owner.email,
      name: owner.name,
      role: 'OWNER',
      businessId: owner.businessId,
      stylistId: null,
      sessionVersion: 0,
    });
    const session = await readSessionToken(token);
    expect(session?.email).toBe('owner@test.com');
    expect(session?.role).toBe('OWNER');
  });

  it('revokes existing sessions when the user session version changes', async () => {
    const session = {
      id: owner.id,
      email: owner.email,
      name: owner.name,
      role: 'OWNER' as const,
      businessId: owner.businessId,
      stylistId: null,
      sessionVersion: owner.sessionVersion,
    };
    await expect(verifySessionUser(session)).resolves.toMatchObject({
      id: owner.id,
      businessId: owner.businessId,
    });

    await prisma.user.update({
      where: { id: owner.id },
      data: { sessionVersion: { increment: 1 } },
    });

    await expect(verifySessionUser(session)).resolves.toBeNull();
  });

  it('rejects unknown emails and wrong passwords with the same null result', async () => {
    await expect(
      authenticateStaff('nobody@test.com', 'password123'),
    ).resolves.toBeNull();
    await expect(
      authenticateStaff('owner@test.com', 'wrong-password'),
    ).resolves.toBeNull();
  });

  it('marks login authentication responses as uncacheable and unindexable', async () => {
    const response = await loginPOST(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      }),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('scopes staff booking listing by role', async () => {
    const ownerBookings = await listStaffBookings(
      { ...owner, role: 'OWNER' },
      {},
    );
    expect(ownerBookings).toHaveLength(2);
    const mayaBookings = await listStaffBookings(
      { ...maya, role: 'STYLIST' },
      {},
    );
    expect(mayaBookings).toHaveLength(1);
    expect(mayaBookings[0].id).toBe(bookingMaya.id);
  });

  it("forbids stylist from updating another stylist's booking", async () => {
    await expect(
      updateStaffBookingStatus(
        { ...maya, role: 'STYLIST' },
        bookingJordan.id,
        'COMPLETED',
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('allows owner to start and complete a booking', async () => {
    // The fixture is in the future relative to the test run, so inject a clock
    // after the appointment start to exercise the time guard deterministically.
    const afterStart = new Date('2027-01-01T00:00:00.000Z');
    const started = await updateStaffBookingStatus(
      { ...owner, role: 'OWNER' },
      bookingMaya.id,
      'IN_PROGRESS',
      afterStart,
    );
    expect(started.status).toBe('IN_PROGRESS');

    const completed = await updateStaffBookingStatus(
      { ...owner, role: 'OWNER' },
      bookingMaya.id,
      'COMPLETED',
      afterStart,
    );
    expect(completed.status).toBe('COMPLETED');
  });

  it('rejects status changes before the appointment starts', async () => {
    const beforeStart = new Date('2026-12-07T00:00:00.000Z');
    await expect(
      updateStaffBookingStatus(
        { ...owner, role: 'OWNER' },
        bookingJordan.id,
        'IN_PROGRESS',
        beforeStart,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });
});
