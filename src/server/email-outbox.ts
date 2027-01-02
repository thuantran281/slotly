import { Prisma } from '@prisma/client';
import { withAdmin } from '@/lib/db';
import { deliverComposedEmail, type ComposedEmail } from '@/server/email';
import { reportError } from '@/server/report-error';

/** Emails are retried with a widening gap, then left FAILED for inspection. */
export const MAX_EMAIL_ATTEMPTS = 6;
const RETRY_DELAYS_MS = [
  60_000, // 1 minute
  5 * 60_000, // 5 minutes
  15 * 60_000, // 15 minutes
  60 * 60_000, // 1 hour
  6 * 60 * 60_000, // 6 hours
];

/** A claim older than this is treated as a crashed worker and can be retried. */
const LOCK_TIMEOUT_MS = 10 * 60_000;

const MAX_BATCH = 50;

export function retryDelayMs(attempts: number): number {
  const index = Math.min(Math.max(attempts - 1, 0), RETRY_DELAYS_MS.length - 1);
  return RETRY_DELAYS_MS[index];
}

type OutboxRow = {
  businessId: string;
  kind: string;
  bookingId: string | null;
  to: string[];
  subject: string;
  text: string;
};

/**
 * Converts rendered emails into outbox rows. Messages with no recipients are
 * dropped: a booking with no owner or stylist email simply has nothing to send.
 * Rows always carry the tenant that produced them so delivery can be fair and
 * scoped per business.
 */
export function outboxRows(
  businessId: string,
  emails: ComposedEmail[],
): OutboxRow[] {
  if (!businessId) throw new Error('outboxRows requires a businessId');
  return emails
    .filter((email) => email.to.length > 0)
    .map((email) => ({
      businessId,
      kind: email.kind,
      bookingId: email.bookingId,
      to: email.to,
      subject: email.subject,
      text: email.text,
    }));
}

/**
 * Writes the emails inside the caller's transaction, so a booking change and
 * its notifications commit together. Duplicate rows are possible if the caller
 * retries a transaction; delivery is at-least-once by design.
 */
export async function enqueueEmails(
  db: Pick<Prisma.TransactionClient, 'emailOutbox'>,
  businessId: string,
  emails: ComposedEmail[],
): Promise<void> {
  const rows = outboxRows(businessId, emails);
  if (rows.length === 0) return;
  await db.emailOutbox.createMany({ data: rows });
}

type ClaimedEmail = OutboxRow & { id: string; attempts: number };

/**
 * Claims due rows with `SKIP LOCKED`, so overlapping workers never send the
 * same message at the same time. Rows stuck in PROCESSING are reclaimed once
 * their lock goes stale.
 *
 * Selection is fair across tenants: candidates are ranked per `businessId`
 * (`rn` = round number within that tenant), then ordered by `rn` first. A
 * tenant with a large backlog can therefore contribute at most one row per
 * round before another tenant gets a turn, so a 1,000-email campaign cannot
 * starve a single confirmation from another salon. The final query locks only
 * the picked rows so `SKIP LOCKED` safety is preserved under concurrent workers.
 */
async function claimEmails(
  limit: number,
  now: Date,
  options: { bookingId?: string; businessId?: string } = {},
): Promise<ClaimedEmail[]> {
  const staleBefore = new Date(now.getTime() - LOCK_TIMEOUT_MS);
  const bookingFilter = options.bookingId
    ? Prisma.sql`AND "bookingId" = ${options.bookingId}`
    : Prisma.empty;
  const businessFilter = options.businessId
    ? Prisma.sql`AND "businessId" = ${options.businessId}`
    : Prisma.empty;

  // The outbox worker intentionally spans all tenants. It runs through the
  // restricted app role with the explicit transaction-local admin bypass.
  return withAdmin(async (tx) => {
    const due = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      WITH ranked AS (
        SELECT "id", "nextAttemptAt",
          ROW_NUMBER() OVER (
            PARTITION BY "businessId"
            ORDER BY "nextAttemptAt" ASC, "id" ASC
          ) AS rn
        FROM "EmailOutbox"
        WHERE (
          "status" = 'PENDING'
          OR ("status" = 'PROCESSING' AND "lockedAt" < ${staleBefore})
        )
        AND "nextAttemptAt" <= ${now}
        ${bookingFilter}
        ${businessFilter}
      ),
      picked AS (
        SELECT "id" FROM ranked
        ORDER BY rn ASC, "nextAttemptAt" ASC, "id" ASC
        LIMIT ${limit}
      )
      SELECT "id" FROM "EmailOutbox"
      WHERE "id" IN (SELECT "id" FROM picked)
      FOR UPDATE SKIP LOCKED
    `);

    if (due.length === 0) return [];

    const ids = due.map((row) => row.id);
    await tx.emailOutbox.updateMany({
      where: { id: { in: ids } },
      data: { status: 'PROCESSING', lockedAt: now },
    });

    return tx.emailOutbox.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        businessId: true,
        kind: true,
        bookingId: true,
        to: true,
        subject: true,
        text: true,
        attempts: true,
      },
    });
  });
}

export type EmailOutboxResult = {
  sent: number;
  retried: number;
  failed: number;
};

/**
 * Delivers due emails. `deliver` is injectable so tests can simulate failures
 * without touching Resend.
 */
export async function processEmailOutbox(
  options: {
    now?: Date;
    limit?: number;
    bookingId?: string;
    businessId?: string;
    deliver?: (email: ComposedEmail) => Promise<void>;
  } = {},
): Promise<EmailOutboxResult> {
  const now = options.now ?? new Date();
  const limit = Math.min(Math.max(options.limit ?? 10, 1), MAX_BATCH);
  const deliver = options.deliver ?? deliverComposedEmail;
  const claimed = await claimEmails(limit, now, {
    bookingId: options.bookingId,
    businessId: options.businessId,
  });
  const result: EmailOutboxResult = { sent: 0, retried: 0, failed: 0 };

  for (const email of claimed) {
    try {
      await deliver({
        kind: email.kind,
        bookingId: email.bookingId,
        to: email.to,
        subject: email.subject,
        text: email.text,
      });

      await withAdmin((tx) =>
        tx.emailOutbox.update({
          where: { id: email.id },
          data: {
            status: 'SENT',
            attempts: email.attempts + 1,
            lockedAt: null,
            lastError: null,
          },
        }),
      );
      result.sent += 1;
    } catch (error) {
      const attempts = email.attempts + 1;
      const exhausted = attempts >= MAX_EMAIL_ATTEMPTS;

      await withAdmin((tx) =>
        tx.emailOutbox.update({
          where: { id: email.id },
          data: {
            status: exhausted ? 'FAILED' : 'PENDING',
            attempts,
            lockedAt: null,
            lastError: (error instanceof Error
              ? error.message
              : String(error)
            ).slice(0, 500),
            nextAttemptAt: exhausted
              ? now
              : new Date(now.getTime() + retryDelayMs(attempts)),
          },
        }),
      );

      if (exhausted) result.failed += 1;
      else result.retried += 1;

      await reportError({
        source: `email-outbox:${email.kind}`,
        error,
        detail: [
          `outbox ${email.id}`,
          `business ${email.businessId}`,
          email.bookingId ? `booking ${email.bookingId}` : null,
          `attempt ${attempts}/${MAX_EMAIL_ATTEMPTS}`,
        ]
          .filter(Boolean)
          .join(' '),
        now,
      });
    }
  }

  return result;
}

/**
 * Deletes delivered rows after they are no longer useful. The body can contain
 * a manage token, so keeping sent mail forever would widen that exposure.
 */
export async function pruneSentEmails(
  now = new Date(),
  retentionDays = 30,
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60_000);
  const { count } = await withAdmin((tx) =>
    tx.emailOutbox.deleteMany({
      where: { status: 'SENT', updatedAt: { lt: cutoff } },
    }),
  );
  return count;
}

/**
 * Best-effort kick used by request handlers and the cron route. Never throws:
 * a delivery problem must not turn a successful booking into an error.
 */
export async function drainEmailOutbox(
  options: {
    limit?: number;
    bookingId?: string;
    businessId?: string;
  } = {},
): Promise<EmailOutboxResult | null> {
  try {
    return await processEmailOutbox(options);
  } catch (error) {
    void reportError({ source: 'email-outbox:drain', error });
    return null;
  }
}
