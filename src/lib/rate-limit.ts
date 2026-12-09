/**
 * Fixed-window rate limiting, independent of the storage backend.
 *
 * Vercel runs each request in a serverless instance, so an in-process map is
 * not a real limit: every instance keeps its own count and cold starts reset
 * it. The store interface exists so production can use a shared Postgres
 * table while tests use {@link MemoryRateLimitStore}.
 *
 * Windows are aligned to absolute boundaries (`windowMs` buckets since the
 * epoch), which makes concurrent instances agree on the window without
 * coordination. The trade-off is a burst at a window boundary: a caller can
 * spend the full budget at 12:59 and again at 13:00. For login and booking
 * that is acceptable; a sliding window would need per-request timestamps.
 */

export type RateLimitRule = {
  /** Maximum requests allowed per window. */
  limit: number;
  /** Window length in milliseconds. */
  windowMs: number;
};

export type RateLimitWindow = {
  key: string;
  /** Aligned start of the window containing the request. */
  windowStart: Date;
  /** When this window (and its counter) expires. */
  expiresAt: Date;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  /** Requests left in this window, floored at zero. */
  remaining: number;
  resetAt: Date;
  /** Whole seconds until the window resets, suitable for `Retry-After`. */
  retryAfterSec: number;
};

export interface RateLimitStore {
  /** Atomically increments the counter for `window` and returns the new count. */
  increment(window: RateLimitWindow): Promise<number>;
  /** Clears the counter for `window`, if the backend supports it. */
  reset(window: RateLimitWindow): Promise<void>;
}

/** Aligns `now` down to the start of its window. */
export function windowFor(
  key: string,
  windowMs: number,
  now: Date,
): RateLimitWindow {
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError(`Invalid rate-limit window: ${windowMs}`);
  }

  const start = Math.floor(now.getTime() / windowMs) * windowMs;
  return {
    key,
    windowStart: new Date(start),
    expiresAt: new Date(start + windowMs),
  };
}

/** Counts one request against `key` and reports whether it is still allowed. */
export async function consume(
  store: RateLimitStore,
  key: string,
  rule: RateLimitRule,
  now = new Date(),
): Promise<RateLimitResult> {
  const window = windowFor(key, rule.windowMs, now);
  const count = await store.increment(window);

  return {
    allowed: count <= rule.limit,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - count),
    resetAt: window.expiresAt,
    retryAfterSec: Math.max(
      1,
      Math.ceil((window.expiresAt.getTime() - now.getTime()) / 1000),
    ),
  };
}

/**
 * Best-effort client address.
 *
 * Vercel sets `x-real-ip` at the edge; `x-forwarded-for` is only trusted as a
 * fallback because the leftmost entry is client-supplied when the app is not
 * behind a proxy that overwrites it.
 */
export function clientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get('x-forwarded-for');
  const first = forwarded?.split(',')[0]?.trim();
  return first || 'unknown';
}

type Entry = { count: number; expiresAt: number };

/** In-memory store for tests and local experiments. Not safe on Vercel. */
export class MemoryRateLimitStore implements RateLimitStore {
  private entries = new Map<string, Entry>();
  private lastSweep = 0;

  async increment(window: RateLimitWindow): Promise<number> {
    this.sweep();
    const key = bucketKey(window);
    const current = this.entries.get(key);
    const count = (current?.count ?? 0) + 1;
    this.entries.set(key, { count, expiresAt: window.expiresAt.getTime() });
    return count;
  }

  async reset(window: RateLimitWindow): Promise<void> {
    this.entries.delete(bucketKey(window));
  }

  private sweep(): void {
    const now = Date.now();
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;

    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}

function bucketKey(window: RateLimitWindow): string {
  return `${window.key}|${window.windowStart.getTime()}`;
}
