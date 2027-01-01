import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient, Role } from '@prisma/client';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;
const TZ = 'UTC';
const NOW = new Date('2027-01-03T08:00:00.000Z');
const DAY = '2027-01-04';
const at = (iso: string) => new Date(`${DAY}T${iso}:00.000Z`);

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

type Session = {
  id: string;
  email: string;
  name: string;
  role: 'OWNER' | 'STYLIST';
  businessId: string;
  stylistId: string | null;
  sessionVersion: number;
};

describeIntegration('tenant isolation matrix (integration)', () => {
  const prisma = makePrisma();
  const prevDb = process.env.DATABASE_URL;
  const prevHops = process.env.TRUSTED_PROXY_HOPS;

  let tenantId: typeof import('../../src/server/tenant').tenantId;
  let findTenantBySlug: typeof import('../../src/server/tenant').findTenantBySlug;
  let listServicesForSession: typeof import('../../src/server/services').listServicesForSession;
  let updateServiceForSession: typeof import('../../src/server/services').updateServiceForSession;
  let listStylistsForSession: typeof import('../../src/server/stylists').listStylistsForSession;
  let updateStylistForSession: typeof import('../../src/server/stylists').updateStylistForSession;
  let setStylistServicesForSession: typeof import('../../src/server/stylists').setStylistServicesForSession;
  let replaceAvailabilityForSession: typeof import('../../src/server/stylists').replaceAvailabilityForSession;
  let createTimeOffForSession: typeof import('../../src/server/stylists').createTimeOffForSession;
  let deleteTimeOffForSession: typeof import('../../src/server/stylists').deleteTimeOffForSession;
  let listStaffBookings: typeof import('../../src/server/staff-bookings').listStaffBookings;
  let updateStaffBookingStatus: typeof import('../../src/server/staff-bookings').updateStaffBookingStatus;
  let cancelStaffBooking: typeof import('../../src/server/staff-bookings').cancelStaffBooking;
  let rescheduleStaffBooking: typeof import('../../src/server/staff-bookings').rescheduleStaffBooking;
  let listStaffRescheduleSlots: typeof import('../../src/server/staff-bookings').listStaffRescheduleSlots;
  let getBookingByToken: typeof import('../../src/server/manage-booking').getBookingByToken;
  let cancelBookingByToken: typeof import('../../src/server/manage-booking').cancelBookingByToken;
  let rescheduleBookingByToken: typeof import('../../src/server/manage-booking').rescheduleBookingByToken;
  let createPublicBooking: typeof import('../../src/server/bookings').createPublicBooking;
  let pruneExpiredRateLimitBuckets: typeof import('../../src/server/rate-limit').pruneExpiredRateLimitBuckets;
  let canAccessStylist: typeof import('../../src/lib/auth').canAccessStylist;
  let GETServices: typeof import('../../src/app/api/public/[slug]/services/route').GET;
  let GETStylists: typeof import('../../src/app/api/public/[slug]/stylists/route').GET;
  let GETAvailability: typeof import('../../src/app/api/public/[slug]/availability/route').GET;
  let POSTBooking: typeof import('../../src/app/api/public/[slug]/bookings/route').POST;

  type Fixture = Awaited<ReturnType<typeof seedFixture>>;
  let f: Fixture;

  async function seedFixture() {
    await resetDb(prisma);

    const businessA = await prisma.business.create({
      data: { name: 'Salon A', slug: 'salon-a', timezone: TZ },
    });
    const businessB = await prisma.business.create({
      data: { name: 'Salon B', slug: 'salon-b', timezone: TZ },
    });

    const makeStylist = (
      businessId: string,
      name: string,
      color: string,
      email: string,
    ) =>
      prisma.stylist
        .create({ data: { businessId, name, color } })
        .then(async (stylist) => {
          const user = await prisma.user.create({
            data: {
              businessId,
              email,
              passwordHash: 'hash',
              name,
              role: Role.STYLIST,
              stylistId: stylist.id,
            },
          });
          return { stylist, user };
        });

    const a1 = await makeStylist(
      businessA.id,
      'Ava',
      '#e11d48',
      'ava@salon-a.test',
    );
    const a2 = await makeStylist(
      businessA.id,
      'Amir',
      '#2563eb',
      'amir@salon-a.test',
    );
    const b1 = await makeStylist(
      businessB.id,
      'Bella',
      '#059669',
      'bella@salon-b.test',
    );

    const ownerA = await prisma.user.create({
      data: {
        businessId: businessA.id,
        email: 'owner@salon-a.test',
        passwordHash: 'hash',
        name: 'Owner A',
        role: Role.OWNER,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        businessId: businessB.id,
        email: 'owner@salon-b.test',
        passwordHash: 'hash',
        name: 'Owner B',
        role: Role.OWNER,
      },
    });

    const serviceA = await prisma.service.create({
      data: {
        businessId: businessA.id,
        name: 'Cut A',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 3500,
      },
    });
    const serviceB = await prisma.service.create({
      data: {
        businessId: businessB.id,
        name: 'Cut B',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 4000,
      },
    });

    await prisma.stylistService.createMany({
      data: [
        { stylistId: a1.stylist.id, serviceId: serviceA.id },
        { stylistId: a2.stylist.id, serviceId: serviceA.id },
        { stylistId: b1.stylist.id, serviceId: serviceB.id },
      ],
    });

    await prisma.availabilityRule.createMany({
      data: [a1.stylist.id, a2.stylist.id, b1.stylist.id].flatMap((stylistId) =>
        [1, 2, 3, 4, 5].map((weekday) => ({
          stylistId,
          weekday,
          startTime: '09:00',
          endTime: '17:00',
        })),
      ),
    });

    const timeOffB = await prisma.timeOff.create({
      data: {
        stylistId: b1.stylist.id,
        startsAt: at('14:00'),
        endsAt: at('15:00'),
        reason: 'Private',
      },
    });

    // The same email is deliberately reused in both tenants.
    const customerA = await prisma.customer.create({
      data: {
        businessId: businessA.id,
        email: 'shared@example.com',
        name: 'Shared A',
      },
    });
    const customerB = await prisma.customer.create({
      data: {
        businessId: businessB.id,
        email: 'shared@example.com',
        name: 'Shared B',
      },
    });

    const makeBooking = (
      businessId: string,
      stylistId: string,
      serviceId: string,
      customerId: string,
      hour: string,
      cancelToken: string,
    ) => {
      const startsAt = at(hour);
      return prisma.booking.create({
        data: {
          businessId,
          stylistId,
          serviceId,
          customerId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 30 * 60_000),
          blockedUntil: new Date(startsAt.getTime() + 40 * 60_000),
          status: 'CONFIRMED',
          cancelToken,
        },
      });
    };

    const bookingA1 = await makeBooking(
      businessA.id,
      a1.stylist.id,
      serviceA.id,
      customerA.id,
      '10:00',
      'tok-a-1',
    );
    const bookingA2 = await makeBooking(
      businessA.id,
      a2.stylist.id,
      serviceA.id,
      customerA.id,
      '11:00',
      'tok-a-2',
    );
    const bookingB1 = await makeBooking(
      businessB.id,
      b1.stylist.id,
      serviceB.id,
      customerB.id,
      '10:00',
      'tok-b-1',
    );

    const session = (
      user: typeof ownerA,
      stylistId: string | null,
    ): Session => ({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      businessId: user.businessId,
      stylistId,
      sessionVersion: user.sessionVersion,
    });

    return {
      businessA,
      businessB,
      ownerA,
      ownerB,
      a1,
      a2,
      b1,
      serviceA,
      serviceB,
      customerA,
      customerB,
      timeOffB,
      bookingA1,
      bookingA2,
      bookingB1,
      ownerASession: session(ownerA, null),
      ownerBSession: session(ownerB, null),
      stylistA1Session: session(a1.user, a1.stylist.id),
      stylistASession: session(a2.user, a2.stylist.id),
      stylistB1Session: session(b1.user, b1.stylist.id),
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.TRUSTED_PROXY_HOPS = '1';
    ({ tenantId, findTenantBySlug } = await import('../../src/server/tenant'));
    ({ listServicesForSession, updateServiceForSession } =
      await import('../../src/server/services'));
    ({
      listStylistsForSession,
      updateStylistForSession,
      setStylistServicesForSession,
      replaceAvailabilityForSession,
      createTimeOffForSession,
      deleteTimeOffForSession,
    } = await import('../../src/server/stylists'));
    ({
      listStaffBookings,
      updateStaffBookingStatus,
      cancelStaffBooking,
      rescheduleStaffBooking,
      listStaffRescheduleSlots,
    } = await import('../../src/server/staff-bookings'));
    ({ getBookingByToken, cancelBookingByToken, rescheduleBookingByToken } =
      await import('../../src/server/manage-booking'));
    ({ createPublicBooking } = await import('../../src/server/bookings'));
    ({ pruneExpiredRateLimitBuckets } =
      await import('../../src/server/rate-limit'));
    ({ canAccessStylist } = await import('../../src/lib/auth'));
    ({ GET: GETServices } =
      await import('../../src/app/api/public/[slug]/services/route'));
    ({ GET: GETStylists } =
      await import('../../src/app/api/public/[slug]/stylists/route'));
    ({ GET: GETAvailability } =
      await import('../../src/app/api/public/[slug]/availability/route'));
    ({ POST: POSTBooking } =
      await import('../../src/app/api/public/[slug]/bookings/route'));
  });

  beforeEach(async () => {
    f = await seedFixture();
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
    if (prevHops === undefined) delete process.env.TRUSTED_PROXY_HOPS;
    else process.env.TRUSTED_PROXY_HOPS = prevHops;
  });

  it('resolves tenant context from session or slug and never from empty sessions', async () => {
    expect(tenantId(f.ownerASession)).toBe(f.businessA.id);
    expect(() => tenantId({ businessId: '' })).toThrow('missing a business');
    expect((await findTenantBySlug('salon-a'))?.id).toBe(f.businessA.id);
    expect(await findTenantBySlug('missing')).toBeNull();
  });

  it('keeps identically emailed customers and their bookings separate per tenant', async () => {
    expect(f.customerA.id).not.toBe(f.customerB.id);

    await prisma.customer.update({
      where: { id: f.customerA.id },
      data: { name: 'Updated A' },
    });
    const [a, b] = await Promise.all([
      prisma.customer.findFirstOrThrow({
        where: { businessId: f.businessA.id, email: 'shared@example.com' },
      }),
      prisma.customer.findFirstOrThrow({
        where: { businessId: f.businessB.id, email: 'shared@example.com' },
      }),
    ]);
    expect(a.name).toBe('Updated A');
    expect(b.name).toBe('Shared B');

    const bookingB = await prisma.booking.findUniqueOrThrow({
      where: { id: f.bookingB1.id },
      include: { customer: true },
    });
    expect(bookingB.customerId).toBe(f.customerB.id);
    expect(bookingB.customer.name).toBe('Shared B');
  });

  it("prevents owner A from reading or mutating tenant B's catalog, staff, and availability", async () => {
    const services = await listServicesForSession(f.ownerASession);
    expect(services.map((s) => s.id)).toEqual([f.serviceA.id]);

    const stylists = await listStylistsForSession(f.ownerASession);
    expect(new Set(stylists.map((s) => s.id))).toEqual(
      new Set([f.a1.stylist.id, f.a2.stylist.id]),
    );

    await expect(
      updateServiceForSession(f.ownerASession, f.serviceB.id, {
        name: 'Hijacked',
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      updateStylistForSession(f.ownerASession, f.b1.stylist.id, {
        name: 'Hijacked',
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      setStylistServicesForSession(f.ownerASession, f.b1.stylist.id, {
        serviceIds: [],
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      setStylistServicesForSession(f.ownerASession, f.a1.stylist.id, {
        serviceIds: [f.serviceB.id],
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      replaceAvailabilityForSession(f.ownerASession, f.b1.stylist.id, {
        rules: [],
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createTimeOffForSession(f.ownerASession, f.b1.stylist.id, {
        startsAt: at('15:00').toISOString(),
        endsAt: at('16:00').toISOString(),
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      deleteTimeOffForSession(f.ownerASession, f.b1.stylist.id, f.timeOffB.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      deleteTimeOffForSession(f.ownerASession, f.a1.stylist.id, f.timeOffB.id),
    ).rejects.toMatchObject({ status: 404 });

    const stored = await prisma.service.findUniqueOrThrow({
      where: { id: f.serviceB.id },
    });
    expect(stored.name).toBe('Cut B');
  });

  it('prevents cross-tenant and cross-stylist booking access and mutation', async () => {
    const ownerA = await listStaffBookings(f.ownerASession, {});
    expect(new Set(ownerA.map((b) => b.id))).toEqual(
      new Set([f.bookingA1.id, f.bookingA2.id]),
    );
    expect(
      await listStaffBookings(f.ownerASession, {
        stylistId: f.b1.stylist.id,
      }),
    ).toEqual([]);

    const stylistA1 = await listStaffBookings(f.stylistA1Session, {});
    expect(stylistA1.map((b) => b.id)).toEqual([f.bookingA1.id]);

    // Tenant mismatch is a 404 (do not reveal that the row exists); same-tenant
    // stylist mismatch is a 403.
    await expect(
      updateStaffBookingStatus(
        f.ownerASession,
        f.bookingB1.id,
        'COMPLETED',
        NOW,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      updateStaffBookingStatus(
        f.stylistA1Session,
        f.bookingB1.id,
        'COMPLETED',
        NOW,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      updateStaffBookingStatus(
        f.stylistA1Session,
        f.bookingA2.id,
        'COMPLETED',
        NOW,
      ),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      cancelStaffBooking(f.ownerASession, f.bookingB1.id, NOW),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      cancelStaffBooking(f.stylistA1Session, f.bookingA2.id, NOW),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      cancelStaffBooking(f.stylistA1Session, f.bookingB1.id, NOW),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      rescheduleStaffBooking(f.ownerASession, f.bookingB1.id, at('13:00'), NOW),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      rescheduleStaffBooking(
        f.stylistA1Session,
        f.bookingA2.id,
        at('13:00'),
        NOW,
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      listStaffRescheduleSlots(f.ownerASession, f.bookingB1.id, {
        from: at('00:00'),
        to: at('23:59'),
        now: NOW,
      }),
    ).rejects.toMatchObject({ status: 404 });

    expect(canAccessStylist(f.ownerASession, f.b1.stylist)).toBe(false);
    expect(canAccessStylist(f.stylistB1Session, f.a1.stylist)).toBe(false);

    const bookingB = await prisma.booking.findUniqueOrThrow({
      where: { id: f.bookingB1.id },
    });
    expect(bookingB.status).toBe('CONFIRMED');
    expect(bookingB.startsAt).toEqual(at('10:00'));
  });

  it('keeps token links scoped to their own booking and tenant', async () => {
    const viewA = await getBookingByToken('tok-a-1');
    const viewB = await getBookingByToken('tok-b-1');
    expect(viewA.business.id).toBe(f.businessA.id);
    expect(viewB.business.id).toBe(f.businessB.id);

    await expect(getBookingByToken('missing-token')).rejects.toMatchObject({
      status: 404,
    });

    await cancelBookingByToken('tok-a-1', NOW);
    await rescheduleBookingByToken('tok-a-2', at('13:00'), NOW);

    const [bookingA1, bookingA2, bookingB1] = await Promise.all([
      prisma.booking.findUniqueOrThrow({ where: { id: f.bookingA1.id } }),
      prisma.booking.findUniqueOrThrow({ where: { id: f.bookingA2.id } }),
      prisma.booking.findUniqueOrThrow({ where: { id: f.bookingB1.id } }),
    ]);
    expect(bookingA1.status).toBe('CANCELLED');
    expect(bookingA2.startsAt).toEqual(at('13:00'));
    expect(bookingB1.status).toBe('CONFIRMED');
    expect(bookingB1.startsAt).toEqual(at('10:00'));
  });

  it('scopes public slug routes to one tenant and emits no-store', async () => {
    const services = await GETServices(
      new Request('http://localhost/api/public/salon-a/services'),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(services.status).toBe(200);
    expect(services.headers.get('cache-control')).toBe('no-store');
    const servicesBody = await services.json();
    expect(servicesBody.business.name).toBe('Salon A');
    expect(servicesBody.services.map((s: { id: string }) => s.id)).toEqual([
      f.serviceA.id,
    ]);

    const stylists = await GETStylists(
      new Request(
        `http://localhost/api/public/salon-a/stylists?serviceId=${f.serviceB.id}`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(stylists.status).toBe(200);
    expect((await stylists.json()).stylists).toEqual([]);

    const ownStylists = await GETStylists(
      new Request(
        `http://localhost/api/public/salon-a/stylists?serviceId=${f.serviceA.id}`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    const ownIds = (await ownStylists.json()).stylists.map(
      (s: { id: string }) => s.id,
    );
    expect(new Set(ownIds)).toEqual(
      new Set([f.a1.stylist.id, f.a2.stylist.id]),
    );

    const crossServiceAvailability = await GETAvailability(
      new Request(
        `http://localhost/api/public/salon-a/availability?stylistId=any&serviceId=${f.serviceB.id}&from=${DAY}T00:00:00.000Z&to=2027-01-05T00:00:00.000Z`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(crossServiceAvailability.status).toBe(404);
    expect(crossServiceAvailability.headers.get('cache-control')).toBe(
      'no-store',
    );

    const crossStylistAvailability = await GETAvailability(
      new Request(
        `http://localhost/api/public/salon-a/availability?stylistId=${f.b1.stylist.id}&serviceId=${f.serviceA.id}&from=${DAY}T00:00:00.000Z&to=2027-01-05T00:00:00.000Z`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(crossStylistAvailability.status).toBe(404);

    const ownAvailability = await GETAvailability(
      new Request(
        `http://localhost/api/public/salon-a/availability?stylistId=${f.a1.stylist.id}&serviceId=${f.serviceA.id}&from=${DAY}T00:00:00.000Z&to=2027-01-05T00:00:00.000Z`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(ownAvailability.status).toBe(200);
    const ownSlots: string[] = (await ownAvailability.json()).slots;
    expect(ownSlots).toContain(at('12:00').toISOString());
    expect(ownSlots).not.toContain(at('10:00').toISOString());

    const oversized = await GETAvailability(
      new Request(
        `http://localhost/api/public/salon-a/availability?stylistId=${f.a1.stylist.id}&serviceId=${f.serviceA.id}&from=2027-01-01T00:00:00.000Z&to=2027-04-01T00:00:00.000Z`,
      ),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(oversized.status).toBe(400);
    expect(oversized.headers.get('cache-control')).toBe('no-store');
  });

  it('rejects cross-tenant service and stylist ids in public booking', async () => {
    const base = {
      startsAt: at('10:00'),
      customer: {
        name: 'Cross Tenant',
        email: 'cross@example.com',
        phone: undefined,
      },
      notes: undefined,
    };
    await expect(
      createPublicBooking(
        'salon-a',
        {
          ...base,
          stylistId: f.a1.stylist.id,
          serviceId: f.serviceB.id,
        },
        NOW,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createPublicBooking(
        'salon-a',
        {
          ...base,
          stylistId: f.b1.stylist.id,
          serviceId: f.serviceA.id,
        },
        NOW,
      ),
    ).rejects.toMatchObject({ status: 404 });

    const response = await POSTBooking(
      new Request('http://localhost/api/public/salon-a/bookings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          stylistId: f.a1.stylist.id,
          serviceId: f.serviceB.id,
          startsAt: at('10:00').toISOString(),
          customer: { name: 'Cross', email: 'cross@example.com' },
        }),
      }),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('attributes queued emails to the booking tenant', async () => {
    await cancelBookingByToken('tok-a-1', NOW);
    await cancelBookingByToken('tok-b-1', NOW);

    const rows = await prisma.emailOutbox.findMany({
      select: { businessId: true, kind: true },
    });
    const aRows = rows.filter((row) => row.businessId === f.businessA.id);
    const bRows = rows.filter((row) => row.businessId === f.businessB.id);
    expect(aRows.length).toBeGreaterThan(0);
    expect(bRows.length).toBeGreaterThan(0);
    expect(
      rows.every(
        (row) =>
          row.businessId === f.businessA.id ||
          row.businessId === f.businessB.id,
      ),
    ).toBe(true);
  });

  it('enforces public read and booking limits per tenant', async () => {
    // Public GET rate limit: 120/min per tenant + caller IP.
    const ip = '203.0.113.60';
    let lastStatus = 0;
    for (let i = 0; i < 121; i += 1) {
      const response = await GETServices(
        new Request('http://localhost/api/public/salon-a/services', {
          headers: { 'x-forwarded-for': ip },
        }),
        { params: Promise.resolve({ slug: 'salon-a' }) },
      );
      lastStatus = response.status;
      if (i < 120) expect(response.status).toBe(200);
    }
    expect(lastStatus).toBe(429);

    // The same caller IP on another tenant still has its own budget.
    const otherTenant = await GETServices(
      new Request('http://localhost/api/public/salon-b/services', {
        headers: { 'x-forwarded-for': ip },
      }),
      { params: Promise.resolve({ slug: 'salon-b' }) },
    );
    expect(otherTenant.status).toBe(200);

    // Booking POST burst limit: 10/hour per IP per tenant.
    const bookingIp = '203.0.113.61';
    for (let i = 0; i < 10; i += 1) {
      const response = await POSTBooking(
        new Request('http://localhost/api/public/salon-a/bookings', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': bookingIp,
          },
          body: '{',
        }),
        { params: Promise.resolve({ slug: 'salon-a' }) },
      );
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    const blocked = await POSTBooking(
      new Request('http://localhost/api/public/salon-a/bookings', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': bookingIp,
        },
        body: '{',
      }),
      { params: Promise.resolve({ slug: 'salon-a' }) },
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBeTruthy();

    const otherBookingTenant = await POSTBooking(
      new Request('http://localhost/api/public/salon-b/bookings', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': bookingIp,
        },
        body: '{',
      }),
      { params: Promise.resolve({ slug: 'salon-b' }) },
    );
    expect(otherBookingTenant.status).toBe(400);
  });

  it('prunes expired rate-limit buckets', async () => {
    const expired = new Date('2026-01-01T00:00:00.000Z');
    await prisma.rateLimitBucket.create({
      data: {
        key: 'old-bucket',
        windowStart: expired,
        count: 1,
        expiresAt: expired,
      },
    });
    const pruned = await pruneExpiredRateLimitBuckets(new Date());
    expect(pruned).toBeGreaterThanOrEqual(1);
    expect(
      await prisma.rateLimitBucket.findUnique({
        where: { key: 'old-bucket' },
      }),
    ).toBeNull();
  });
});
