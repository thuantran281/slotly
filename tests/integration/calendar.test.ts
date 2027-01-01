import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeIntegration = TEST_DATABASE_URL ? describe : describe.skip;

if (TEST_DATABASE_URL) {
  process.env.DATABASE_URL = TEST_DATABASE_URL;
}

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

describeIntegration('calendar download route (integration)', () => {
  const prisma = makePrisma();
  const previousDatabaseUrl = process.env.DATABASE_URL;
  const previousSiteUrl = process.env.SITE_URL;

  let GET: typeof import('../../src/app/api/public/bookings/[token]/calendar/route').GET;
  let token: string;
  let bookingId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.SITE_URL = 'https://slotly.test';
    ({ GET } =
      await import('../../src/app/api/public/bookings/[token]/calendar/route'));
    await resetDb(prisma);

    const business = await prisma.business.create({
      data: {
        name: 'Test Salon',
        slug: 'calendar-salon',
        timezone: 'America/New_York',
      },
      select: { id: true },
    });
    const stylist = await prisma.stylist.create({
      data: { businessId: business.id, name: 'Taylor', color: '#111827' },
      select: { id: true },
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
    const customer = await prisma.customer.create({
      data: {
        businessId: business.id,
        name: 'Test Customer',
        email: 'calendar@example.com',
      },
      select: { id: true },
    });

    token = 'calendar-test-token';
    const booking = await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylist.id,
        serviceId: service.id,
        customerId: customer.id,
        startsAt: new Date('2026-12-14T15:00:00.000Z'),
        endsAt: new Date('2026-12-14T15:30:00.000Z'),
        blockedUntil: new Date('2026-12-14T15:40:00.000Z'),
        cancelToken: token,
      },
      select: { id: true },
    });
    bookingId = booking.id;
  });

  afterAll(async () => {
    await resetDb(prisma);
    await prisma.$disconnect();
    if (previousDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = previousDatabaseUrl;
    }
    if (previousSiteUrl === undefined) {
      delete process.env.SITE_URL;
    } else {
      process.env.SITE_URL = previousSiteUrl;
    }
  });

  async function download(requestToken: string): Promise<Response> {
    return GET(
      new Request(
        `http://localhost/api/public/bookings/${requestToken}/calendar`,
      ),
      {
        params: Promise.resolve({ token: requestToken }),
      },
    );
  }

  it('downloads a confirmed booking as an iCalendar attachment', async () => {
    const response = await download(token);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/calendar');
    expect(response.headers.get('content-disposition')).toContain(
      'filename="slotly-2026-12-14.ics"',
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');

    const body = await response.text();
    const unfolded = body.replace(/\r\n /g, '');
    expect(body).toContain('BEGIN:VCALENDAR');
    expect(body).toContain(`UID:${bookingId}@slotly`);
    expect(body).toContain('DTSTART:20261214T150000Z');
    expect(body).toContain('SUMMARY:Haircut at Test Salon');
    expect(unfolded).toContain('Manage or cancel this booking:');
    expect(unfolded).toContain(`https://slotly.test/b/${token}`);
    expect(body).toContain('STATUS:CONFIRMED');
  });

  it('marks a cancelled booking as cancelled in the file', async () => {
    await prisma.booking.update({
      where: { id: bookingId },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });

    const body = await (await download(token)).text();
    expect(body).toContain('STATUS:CANCELLED');
  });

  it('returns 404 for an unknown token', async () => {
    const response = await download('missing-token');
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: 'Booking not found',
    });
  });
});
