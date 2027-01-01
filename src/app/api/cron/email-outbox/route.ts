import { timingSafeEqual } from 'node:crypto';
import { NextResponse } from 'next/server';
import { processEmailOutbox, pruneSentEmails } from '@/server/email-outbox';
import { pruneExpiredRateLimitBuckets } from '@/server/rate-limit';
import { reportError } from '@/server/report-error';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function hasValidCronSecret(authorization: string | null, secret: string) {
  if (!authorization) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authorization);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Retries queued notification emails. Vercel Cron calls this with
 * `Authorization: Bearer $CRON_SECRET`; without a secret the route is closed in
 * production and open in development for manual testing.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;

  if (secret) {
    const authorization = request.headers.get('authorization');
    if (!hasValidCronSecret(authorization, secret)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } },
      );
    }
  } else if (process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { error: 'CRON_SECRET is not configured' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const result = await processEmailOutbox({ limit: 50 });
    const pruned = await pruneSentEmails();
    const rateLimitsPruned = await pruneExpiredRateLimitBuckets();
    return NextResponse.json(
      { ...result, pruned, rateLimitsPruned },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    void reportError({
      source: 'email-outbox:cron',
      error,
      method: 'GET',
      path: '/api/cron/email-outbox',
    });
    return NextResponse.json(
      { error: 'Email outbox failed' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
