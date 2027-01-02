import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { withAdmin } from '@/lib/db';
import {
  clientIp,
  consume,
  windowFor,
  type RateLimitResult,
  type RateLimitRule,
  type RateLimitStore,
  type RateLimitWindow,
} from '@/lib/rate-limit';
import { reportError } from '@/server/report-error';
import {
  PUBLIC_READ_LIMIT,
  PUBLIC_READ_WINDOW_MS,
  publicReadLimitKey,
} from '@/lib/rate-limit-keys';

export { PUBLIC_READ_LIMIT, PUBLIC_READ_WINDOW_MS };

/**
 * Keeps the namespace (for debugging) but hashes the identifier, so the table
 * does not accumulate raw IP addresses and email addresses.
 */
function storageKey(key: string): string {
  const separator = key.indexOf(':');
  if (separator === -1) {
    return createHash('sha256').update(key).digest('hex').slice(0, 32);
  }

  const namespace = key.slice(0, separator);
  const digest = createHash('sha256')
    .update(key.slice(separator + 1))
    .digest('hex')
    .slice(0, 32);
  return `${namespace}:${digest}`;
}

/**
 * Postgres-backed store so every serverless instance shares one counter.
 *
 * `ON CONFLICT` does the read-modify-write in a single statement, so parallel
 * requests cannot lose an increment the way `find` + `update` would. A row is
 * reused across windows: when the stored `windowStart` differs the count
 * restarts at 1.
 */
class PrismaRateLimitStore implements RateLimitStore {
  async increment(window: RateLimitWindow): Promise<number> {
    const key = storageKey(window.key);
    // Rate limits are global/system data (tenant keys are hashed into `key`),
    // so they run through the restricted role with the explicit admin bypass.
    const rows = await withAdmin(
      (tx) =>
        tx.$queryRaw<Array<{ count: number }>>`
        INSERT INTO "RateLimitBucket" ("key", "windowStart", "count", "expiresAt")
        VALUES (${key}, ${window.windowStart}, 1, ${window.expiresAt})
        ON CONFLICT ("key") DO UPDATE
        SET "count" = CASE
              WHEN "RateLimitBucket"."windowStart" = EXCLUDED."windowStart"
                THEN "RateLimitBucket"."count" + 1
              ELSE 1
            END,
            "windowStart" = EXCLUDED."windowStart",
            "expiresAt" = EXCLUDED."expiresAt"
        RETURNING "count"
      `,
    );

    // Opportunistically drop rows that have been idle for a day so the table
    // stays small without needing a cron job.
    if (Math.random() < 0.01) {
      const cutoff = new Date(Date.now() - 24 * 60 * 60_000);
      void withAdmin(
        (tx) =>
          tx.$executeRaw`DELETE FROM "RateLimitBucket" WHERE "expiresAt" < ${cutoff}`,
      ).catch(() => undefined);
    }

    return Number(rows[0]?.count ?? 1);
  }

  async reset(window: RateLimitWindow): Promise<void> {
    await withAdmin(
      (tx) => tx.$executeRaw`
        DELETE FROM "RateLimitBucket"
        WHERE "key" = ${storageKey(window.key)}
          AND "windowStart" = ${window.windowStart}
      `,
    );
  }
}

const store: RateLimitStore = new PrismaRateLimitStore();

/**
 * Counts one request. A broken limiter must never take the app down, so store
 * failures fail open and log loudly instead of returning 500.
 */
export async function enforceRateLimit(
  key: string,
  rule: RateLimitRule,
  now = new Date(),
): Promise<RateLimitResult> {
  try {
    return await consume(store, key, rule, now);
  } catch (error) {
    // Not awaited: a database outage should not make every request wait on a
    // webhook before failing open.
    void reportError({
      source: 'rate-limit:store',
      error,
      detail: `namespace ${key.split(':')[0]}`,
    });

    return {
      allowed: true,
      limit: rule.limit,
      remaining: rule.limit,
      resetAt: new Date(now.getTime() + rule.windowMs),
      retryAfterSec: Math.ceil(rule.windowMs / 1000),
    };
  }
}

/** Applies every check, returning the first one that rejected the request. */
export async function firstBlocked(
  checks: Array<{ key: string; rule: RateLimitRule }>,
  now = new Date(),
): Promise<RateLimitResult | null> {
  const results = await Promise.all(
    checks.map((check) => enforceRateLimit(check.key, check.rule, now)),
  );
  return results.find((result) => !result.allowed) ?? null;
}

/** Forgets a counter, e.g. the per-account failure count after a good login. */
export async function clearRateLimit(
  key: string,
  windowMs: number,
  now = new Date(),
): Promise<void> {
  try {
    await store.reset(windowFor(key, windowMs, now));
  } catch (error) {
    void reportError({
      source: 'rate-limit:reset',
      error,
      detail: `namespace ${key.split(':')[0]}`,
    });
  }
}

export function rateLimitedResponse(result: RateLimitResult): NextResponse {
  return NextResponse.json(
    { error: 'Too many requests. Please try again later.' },
    {
      status: 429,
      headers: {
        'Retry-After': String(result.retryAfterSec),
        'X-RateLimit-Limit': String(result.limit),
        'X-RateLimit-Remaining': String(result.remaining),
        'X-RateLimit-Reset': String(Math.ceil(result.resetAt.getTime() / 1000)),
        'Cache-Control': 'no-store',
      },
    },
  );
}

/** Rate limit for public read routes, namespaced per tenant and caller IP. */
export async function enforcePublicReadLimit(
  businessId: string,
  request: Request,
  now = new Date(),
): Promise<RateLimitResult> {
  return enforceRateLimit(
    publicReadLimitKey(businessId, clientIp(request)),
    { limit: PUBLIC_READ_LIMIT, windowMs: PUBLIC_READ_WINDOW_MS },
    now,
  );
}

/** Drops expired counters; called by the cron route as a safety net. */
export async function pruneExpiredRateLimitBuckets(
  now = new Date(),
): Promise<number> {
  try {
    const { count } = await withAdmin((tx) =>
      tx.rateLimitBucket.deleteMany({
        where: { expiresAt: { lt: now } },
      }),
    );
    return count;
  } catch (error) {
    void reportError({ source: 'rate-limit:prune', error });
    return 0;
  }
}
