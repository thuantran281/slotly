import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient, Role } from '@prisma/client';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;
const TZ = 'UTC';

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

const TENANT_TABLES = [
  'Business',
  'User',
  'Stylist',
  'Service',
  'StylistService',
  'AvailabilityRule',
  'TimeOff',
  'Customer',
  'Booking',
  'EmailOutbox',
];

describeIntegration('Postgres row level security (integration)', () => {
  const prisma = makePrisma();
  let withTenant: typeof import('../../src/lib/db').withTenant;
  let withAdmin: typeof import('../../src/lib/db').withAdmin;

  type Fixture = Awaited<ReturnType<typeof seedFixture>>;
  let f: Fixture;

  async function seedFixture() {
    await resetDb(prisma);

    const businessA = await prisma.business.create({
      data: { name: 'RLS Salon A', slug: 'rls-salon-a', timezone: TZ },
    });
    const businessB = await prisma.business.create({
      data: { name: 'RLS Salon B', slug: 'rls-salon-b', timezone: TZ },
    });

    const ownerA = await prisma.user.create({
      data: {
        businessId: businessA.id,
        email: 'owner-a@rls.test',
        passwordHash: 'hash',
        name: 'Owner A',
        role: Role.OWNER,
      },
    });
    const ownerB = await prisma.user.create({
      data: {
        businessId: businessB.id,
        email: 'owner-b@rls.test',
        passwordHash: 'hash',
        name: 'Owner B',
        role: Role.OWNER,
      },
    });

    const stylistA = await prisma.stylist.create({
      data: { businessId: businessA.id, name: 'Stylist A', color: '#111111' },
    });
    const stylistB = await prisma.stylist.create({
      data: { businessId: businessB.id, name: 'Stylist B', color: '#222222' },
    });

    const serviceA = await prisma.service.create({
      data: {
        businessId: businessA.id,
        name: 'Service A',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 3000,
      },
    });
    const serviceB = await prisma.service.create({
      data: {
        businessId: businessB.id,
        name: 'Service B',
        durationMin: 30,
        bufferAfterMin: 10,
        priceCents: 4000,
      },
    });

    const assignmentA = await prisma.stylistService.create({
      data: { stylistId: stylistA.id, serviceId: serviceA.id },
    });
    const assignmentB = await prisma.stylistService.create({
      data: { stylistId: stylistB.id, serviceId: serviceB.id },
    });

    const ruleA = await prisma.availabilityRule.create({
      data: {
        stylistId: stylistA.id,
        weekday: 1,
        startTime: '09:00',
        endTime: '17:00',
      },
    });
    const ruleB = await prisma.availabilityRule.create({
      data: {
        stylistId: stylistB.id,
        weekday: 2,
        startTime: '10:00',
        endTime: '18:00',
      },
    });

    const timeOffA = await prisma.timeOff.create({
      data: {
        stylistId: stylistA.id,
        startsAt: new Date('2027-02-01T10:00:00.000Z'),
        endsAt: new Date('2027-02-01T11:00:00.000Z'),
        reason: 'A off',
      },
    });
    const timeOffB = await prisma.timeOff.create({
      data: {
        stylistId: stylistB.id,
        startsAt: new Date('2027-02-02T10:00:00.000Z'),
        endsAt: new Date('2027-02-02T11:00:00.000Z'),
        reason: 'B off',
      },
    });

    const customerA = await prisma.customer.create({
      data: {
        businessId: businessA.id,
        email: 'shared@rls.test',
        name: 'Customer A',
      },
    });
    const customerB = await prisma.customer.create({
      data: {
        businessId: businessB.id,
        email: 'shared@rls.test',
        name: 'Customer B',
      },
    });

    const bookingBase = {
      status: 'CONFIRMED' as const,
      startsAt: new Date('2027-02-03T10:00:00.000Z'),
      endsAt: new Date('2027-02-03T10:30:00.000Z'),
      blockedUntil: new Date('2027-02-03T10:40:00.000Z'),
    };
    const bookingA = await prisma.booking.create({
      data: {
        ...bookingBase,
        businessId: businessA.id,
        stylistId: stylistA.id,
        serviceId: serviceA.id,
        customerId: customerA.id,
        cancelToken: 'rls-token-a',
      },
    });
    const bookingB = await prisma.booking.create({
      data: {
        ...bookingBase,
        startsAt: new Date('2027-02-03T12:00:00.000Z'),
        endsAt: new Date('2027-02-03T12:30:00.000Z'),
        blockedUntil: new Date('2027-02-03T12:40:00.000Z'),
        businessId: businessB.id,
        stylistId: stylistB.id,
        serviceId: serviceB.id,
        customerId: customerB.id,
        cancelToken: 'rls-token-b',
      },
    });

    const outboxA = await prisma.emailOutbox.create({
      data: {
        businessId: businessA.id,
        kind: 'booking confirmation',
        bookingId: bookingA.id,
        to: ['a@rls.test'],
        subject: 'A',
        text: 'A',
      },
    });
    const outboxB = await prisma.emailOutbox.create({
      data: {
        businessId: businessB.id,
        kind: 'booking confirmation',
        bookingId: bookingB.id,
        to: ['b@rls.test'],
        subject: 'B',
        text: 'B',
      },
    });

    return {
      businessA,
      businessB,
      ownerA,
      ownerB,
      stylistA,
      stylistB,
      serviceA,
      serviceB,
      assignmentA,
      assignmentB,
      ruleA,
      ruleB,
      timeOffA,
      timeOffB,
      customerA,
      customerB,
      bookingA,
      bookingB,
      outboxA,
      outboxB,
    };
  }

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    ({ withTenant, withAdmin } = await import('../../src/lib/db'));
    f = await seedFixture();
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
  });

  it('enables and forces RLS with policies on every tenant-owned table', async () => {
    const tables = await prisma.$queryRaw<
      Array<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
        policies: number;
      }>
    >`
      SELECT c.relname,
             c.relrowsecurity,
             c.relforcerowsecurity,
             (
               SELECT count(*)::int
               FROM pg_policy p
               WHERE p.polrelid = c.oid
             ) AS policies
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
    `;
    const byName = new Map(tables.map((row) => [row.relname, row]));
    for (const table of TENANT_TABLES) {
      const row = byName.get(table);
      expect(row, table).toBeDefined();
      expect(row?.relrowsecurity, table).toBe(true);
      expect(row?.relforcerowsecurity, table).toBe(true);
      expect(row?.policies, table).toBeGreaterThan(0);
    }

    const roles = await prisma.$queryRaw<
      Array<{
        rolname: string;
        rolsuper: boolean;
        rolbypassrls: boolean;
        rolcanlogin: boolean;
      }>
    >`
      SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
      FROM pg_roles
      WHERE rolname = 'slotly_app'
    `;
    expect(roles).toEqual([
      {
        rolname: 'slotly_app',
        rolsuper: false,
        rolbypassrls: false,
        rolcanlogin: false,
      },
    ]);
  });

  it('scopes unfiltered queries to the current tenant only', async () => {
    const scoped = await withTenant(f.businessA.id, async (tx) => {
      const businesses = await tx.business.findMany({ select: { id: true } });
      const users = await tx.user.findMany({ select: { id: true } });
      const stylists = await tx.stylist.findMany({ select: { id: true } });
      const services = await tx.service.findMany({ select: { id: true } });
      const assignments = await tx.stylistService.findMany({
        select: { stylistId: true, serviceId: true },
      });
      const rules = await tx.availabilityRule.findMany({
        select: { id: true },
      });
      const timeOff = await tx.timeOff.findMany({ select: { id: true } });
      const customers = await tx.customer.findMany({
        select: { id: true, email: true },
      });
      const bookings = await tx.booking.findMany({
        select: { id: true, businessId: true },
      });
      const outbox = await tx.emailOutbox.findMany({ select: { id: true } });
      const otherBooking = await tx.booking.findUnique({
        where: { id: f.bookingB.id },
      });
      const otherService = await tx.service.findUnique({
        where: { id: f.serviceB.id },
      });
      return {
        businessIds: businesses.map((row) => row.id),
        userIds: users.map((row) => row.id),
        stylistIds: stylists.map((row) => row.id),
        serviceIds: services.map((row) => row.id),
        assignments,
        ruleIds: rules.map((row) => row.id),
        timeOffIds: timeOff.map((row) => row.id),
        customerIds: customers.map((row) => row.id),
        customerEmails: customers.map((row) => row.email),
        bookings,
        outboxIds: outbox.map((row) => row.id),
        otherBooking,
        otherService,
      };
    });

    expect(scoped.businessIds).toEqual([f.businessA.id]);
    expect(scoped.userIds).toEqual([f.ownerA.id]);
    expect(scoped.stylistIds).toEqual([f.stylistA.id]);
    expect(scoped.serviceIds).toEqual([f.serviceA.id]);
    expect(scoped.assignments).toEqual([
      { stylistId: f.stylistA.id, serviceId: f.serviceA.id },
    ]);
    expect(scoped.ruleIds).toEqual([f.ruleA.id]);
    expect(scoped.timeOffIds).toEqual([f.timeOffA.id]);
    expect(scoped.customerIds).toEqual([f.customerA.id]);
    expect(scoped.customerEmails).toEqual(['shared@rls.test']);
    expect(scoped.bookings).toEqual([
      { id: f.bookingA.id, businessId: f.businessA.id },
    ]);
    expect(scoped.outboxIds).toEqual([f.outboxA.id]);
    expect(scoped.otherBooking).toBeNull();
    expect(scoped.otherService).toBeNull();
  });

  it('rejects inserts and suppresses updates that cross the tenant boundary', async () => {
    await expect(
      withTenant(f.businessA.id, (tx) =>
        tx.service.create({
          data: {
            businessId: f.businessB.id,
            name: 'Breakout service',
            durationMin: 30,
            bufferAfterMin: 10,
            priceCents: 1000,
          },
        }),
      ),
    ).rejects.toThrow();

    await expect(
      withTenant(f.businessA.id, (tx) =>
        tx.timeOff.create({
          data: {
            stylistId: f.stylistB.id,
            startsAt: new Date('2027-02-04T10:00:00.000Z'),
            endsAt: new Date('2027-02-04T11:00:00.000Z'),
          },
        }),
      ),
    ).rejects.toThrow();

    await expect(
      withTenant(f.businessA.id, (tx) =>
        tx.stylistService.create({
          data: { stylistId: f.stylistA.id, serviceId: f.serviceB.id },
        }),
      ),
    ).rejects.toThrow();

    const result = await withTenant(f.businessA.id, async (tx) => {
      const updated = await tx.booking.updateMany({
        where: { id: f.bookingB.id },
        data: { notes: 'cross-tenant write' },
      });
      const deleted = await tx.service.deleteMany({
        where: { id: f.serviceB.id },
      });
      return { updated: updated.count, deleted: deleted.count };
    });

    expect(result).toEqual({ updated: 0, deleted: 0 });
    const bookingB = await prisma.booking.findUniqueOrThrow({
      where: { id: f.bookingB.id },
      select: { notes: true },
    });
    const breakout = await prisma.service.findFirst({
      where: { name: 'Breakout service' },
      select: { id: true },
    });
    const serviceB = await prisma.service.findUnique({
      where: { id: f.serviceB.id },
      select: { id: true },
    });
    expect(bookingB.notes).toBeNull();
    expect(breakout).toBeNull();
    expect(serviceB?.id).toBe(f.serviceB.id);
  });

  it('denies access when the restricted role has no tenant or bypass context', async () => {
    const unscopedCount = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE slotly_app');
      const rows = await tx.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM "Booking"
      `;
      return rows[0]?.count;
    });
    expect(unscopedCount).toBe(0);

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE slotly_app');
        await tx.service.create({
          data: {
            businessId: f.businessA.id,
            name: 'No context service',
            durationMin: 30,
            bufferAfterMin: 10,
            priceCents: 1000,
          },
        });
      }),
    ).rejects.toThrow();

    const noContextService = await prisma.service.findFirst({
      where: { name: 'No context service' },
      select: { id: true },
    });
    expect(noContextService).toBeNull();
  });

  it('keeps tenant and admin context transaction-local and lets admin bypass explicitly', async () => {
    const tenantContext = await withTenant(
      f.businessA.id,
      (tx) =>
        tx.$queryRaw<Array<{ businessId: string; bypass: string }>>`
        SELECT current_setting('app.business_id', true) AS "businessId",
               current_setting('app.bypass_rls', true) AS bypass
      `,
    );
    expect(tenantContext).toEqual([
      { businessId: f.businessA.id, bypass: 'off' },
    ]);

    const adminContext = await withAdmin(
      (tx) =>
        tx.$queryRaw<Array<{ businessId: string; bypass: string }>>`
        SELECT current_setting('app.business_id', true) AS "businessId",
               current_setting('app.bypass_rls', true) AS bypass
      `,
    );
    expect(adminContext).toEqual([{ businessId: '', bypass: 'on' }]);

    const allBookings = await withAdmin((tx) =>
      tx.booking.findMany({
        select: { id: true, businessId: true },
        orderBy: { businessId: 'asc' },
      }),
    );
    expect(new Set(allBookings.map((row) => row.id))).toEqual(
      new Set([f.bookingA.id, f.bookingB.id]),
    );

    // Sequential tenant contexts do not leak the previous tenant's setting.
    const nextTenantBookings = await withTenant(f.businessB.id, (tx) =>
      tx.booking.findMany({ select: { id: true } }),
    );
    expect(nextTenantBookings).toEqual([{ id: f.bookingB.id }]);
  });
});
