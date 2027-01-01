import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import type { ComposedEmail } from '@/server/email';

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

const email: ComposedEmail = {
  kind: 'booking confirmation',
  bookingId: null,
  to: ['customer@example.com'],
  subject: 'Your booking at Test Salon',
  text: 'Confirmed',
};

describeIntegration('email outbox (integration)', () => {
  const prisma = makePrisma();
  const previousDatabaseUrl = process.env.DATABASE_URL;

  let enqueueEmails: typeof import('../../src/server/email-outbox').enqueueEmails;
  let processEmailOutbox: typeof import('../../src/server/email-outbox').processEmailOutbox;
  let maxAttempts: number;
  let bookingId: string;
  let businessId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    const outbox = await import('../../src/server/email-outbox');
    enqueueEmails = outbox.enqueueEmails;
    processEmailOutbox = outbox.processEmailOutbox;
    maxAttempts = outbox.MAX_EMAIL_ATTEMPTS;

    await resetDb(prisma);

    const business = await prisma.business.create({
      data: {
        name: 'Test Salon',
        slug: 'outbox-salon',
        timezone: 'America/New_York',
      },
      select: { id: true },
    });
    businessId = business.id;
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
        email: 'outbox@example.com',
      },
      select: { id: true },
    });
    const booking = await prisma.booking.create({
      data: {
        businessId: business.id,
        stylistId: stylist.id,
        serviceId: service.id,
        customerId: customer.id,
        startsAt: new Date('2026-12-14T15:00:00.000Z'),
        endsAt: new Date('2026-12-14T15:30:00.000Z'),
        blockedUntil: new Date('2026-12-14T15:40:00.000Z'),
        cancelToken: 'outbox-token',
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
  });

  it('retries a failed delivery with backoff, then marks it sent', async () => {
    const now = new Date('2026-12-09T12:00:00.000Z');
    await enqueueEmails(prisma, businessId, [{ ...email, bookingId }]);
    // The schema default is the database clock; backdate the row so the
    // injected `now` is treated as due regardless of when CI runs.
    await prisma.emailOutbox.updateMany({
      data: { nextAttemptAt: new Date(now.getTime() - 1_000) },
    });

    const first = await processEmailOutbox({
      now,
      deliver: async () => {
        throw new Error('resend is down');
      },
    });
    expect(first).toEqual({ sent: 0, retried: 1, failed: 0 });

    let row = await prisma.emailOutbox.findFirstOrThrow({
      where: { bookingId },
    });
    expect(row.status).toBe('PENDING');
    expect(row.attempts).toBe(1);
    expect(row.lastError).toContain('resend is down');
    expect(row.nextAttemptAt.getTime()).toBe(now.getTime() + 60_000);

    // Still inside the backoff window: nothing is claimed.
    const tooEarly = await processEmailOutbox({
      now: new Date(now.getTime() + 30_000),
      deliver: async () => undefined,
    });
    expect(tooEarly).toEqual({ sent: 0, retried: 0, failed: 0 });

    const delivered: string[] = [];
    const second = await processEmailOutbox({
      now: new Date(now.getTime() + 61_000),
      deliver: async (outgoing) => {
        delivered.push(outgoing.subject);
      },
    });
    expect(second).toEqual({ sent: 1, retried: 0, failed: 0 });
    expect(delivered).toEqual(['Your booking at Test Salon']);

    row = await prisma.emailOutbox.findFirstOrThrow({ where: { bookingId } });
    expect(row.status).toBe('SENT');
    expect(row.attempts).toBe(2);
    expect(row.lastError).toBeNull();
  });

  it('marks the row FAILED once the attempts are exhausted', async () => {
    await prisma.emailOutbox.deleteMany();
    const now = new Date('2026-12-10T12:00:00.000Z');
    await prisma.emailOutbox.create({
      data: {
        businessId,
        kind: 'staff notification',
        bookingId,
        to: ['owner@example.com'],
        subject: 'New booking',
        text: 'Body',
        attempts: maxAttempts - 1,
        nextAttemptAt: now,
      },
    });

    const result = await processEmailOutbox({
      now,
      deliver: async () => {
        throw new Error('still down');
      },
    });
    expect(result).toEqual({ sent: 0, retried: 0, failed: 1 });

    const row = await prisma.emailOutbox.findFirstOrThrow({
      where: { bookingId },
    });
    expect(row.status).toBe('FAILED');
    expect(row.attempts).toBe(maxAttempts);
  });

  it('drains only the requested booking', async () => {
    await prisma.emailOutbox.deleteMany();
    const now = new Date('2026-12-11T12:00:00.000Z');
    await enqueueEmails(prisma, businessId, [
      { ...email, kind: 'other booking', bookingId: null },
      { ...email, kind: 'this booking', bookingId },
    ]);
    await prisma.emailOutbox.updateMany({
      data: { nextAttemptAt: new Date(now.getTime() - 1_000) },
    });

    const result = await processEmailOutbox({
      now,
      bookingId,
      deliver: async () => undefined,
    });
    expect(result.sent).toBe(1);

    const rows = await prisma.emailOutbox.findMany({
      select: { kind: true, status: true },
      orderBy: { kind: 'asc' },
    });
    expect(rows).toEqual([
      { kind: 'other booking', status: 'PENDING' },
      { kind: 'this booking', status: 'SENT' },
    ]);
  });

  it('claims fairly across tenants so a backlog cannot starve another tenant', async () => {
    await prisma.emailOutbox.deleteMany();
    const busy = await prisma.business.create({
      data: { name: 'Busy Salon', slug: 'busy-salon', timezone: 'UTC' },
      select: { id: true },
    });
    const quiet = await prisma.business.create({
      data: { name: 'Quiet Salon', slug: 'quiet-salon', timezone: 'UTC' },
      select: { id: true },
    });

    const now = new Date('2026-12-12T12:00:00.000Z');
    const older = new Date(now.getTime() - 60_000);

    await enqueueEmails(
      prisma,
      busy.id,
      Array.from({ length: 20 }, (_, i) => ({
        ...email,
        kind: `busy-${i}`,
        bookingId: null,
      })),
    );
    await enqueueEmails(prisma, quiet.id, [
      { ...email, kind: 'quiet-1', bookingId: null },
    ]);

    // Busy tenant rows are older, so an unfair order would take the whole batch.
    await prisma.emailOutbox.updateMany({
      where: { businessId: busy.id },
      data: { nextAttemptAt: older },
    });
    await prisma.emailOutbox.updateMany({
      where: { businessId: quiet.id },
      data: { nextAttemptAt: now },
    });

    const delivered: string[] = [];
    const result = await processEmailOutbox({
      now,
      limit: 2,
      deliver: async (outgoing) => {
        delivered.push(outgoing.kind);
      },
    });

    expect(result.sent).toBe(2);
    expect(delivered).toContain('quiet-1');
    expect(delivered.filter((kind) => kind.startsWith('busy-')).length).toBe(1);
    expect(
      await prisma.emailOutbox.count({
        where: { businessId: busy.id, status: 'PENDING' },
      }),
    ).toBe(19);
    expect(
      await prisma.emailOutbox.count({
        where: { businessId: quiet.id, status: 'SENT' },
      }),
    ).toBe(1);
  });

  it('drains only the requested tenant when a businessId is supplied', async () => {
    await prisma.emailOutbox.deleteMany();
    const other = await prisma.business.create({
      data: { name: 'Other Salon', slug: 'other-salon', timezone: 'UTC' },
      select: { id: true },
    });
    const now = new Date('2026-12-13T12:00:00.000Z');
    await enqueueEmails(prisma, businessId, [
      { ...email, kind: 'mine', bookingId: null },
    ]);
    await enqueueEmails(prisma, other.id, [
      { ...email, kind: 'theirs', bookingId: null },
    ]);
    await prisma.emailOutbox.updateMany({
      data: { nextAttemptAt: new Date(now.getTime() - 1_000) },
    });

    const result = await processEmailOutbox({
      now,
      businessId,
      deliver: async () => undefined,
    });
    expect(result.sent).toBe(1);

    const rows = await prisma.emailOutbox.findMany({
      select: { kind: true, status: true },
      orderBy: { kind: 'asc' },
    });
    expect(rows).toEqual([
      { kind: 'mine', status: 'SENT' },
      { kind: 'theirs', status: 'PENDING' },
    ]);
  });
});
