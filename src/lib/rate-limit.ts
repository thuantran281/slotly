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
 * Client address for rate limiting.
 *
 * Forwarding headers are only trusted when the request passed through a known
 * number of proxies (`TRUSTED_PROXY_HOPS`, default 1 on Vercel, 0 elsewhere).
 * The proxy appends the address it observed to `x-forwarded-for`, so the
 * trusted entry is counted from the right - never the client-supplied leftmost
 * value - and a spoofed `x-real-ip` header is ignored. Deployments without a
 * known proxy share a single `unknown` bucket rather than trusting attacker
 * controlled headers.
 */
export type ClientIpOptions = { trustedProxyHops?: number };

function configuredProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS;
  if (raw !== undefined && raw.trim() !== '') {
    const hops = Number(raw);
    if (Number.isInteger(hops) && hops >= 0 && hops <= 10) return hops;
  }
  return process.env.VERCEL ? 1 : 0;
}

export function clientIp(
  request: Request,
  options: ClientIpOptions = {},
): string {
  const hops = options.trustedProxyHops ?? configuredProxyHops();
  if (hops <= 0) return 'unknown';

  const forwarded = request.headers.get('x-forwarded-for');
  if (!forwarded) return 'unknown';

  const entries = forwarded
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const candidate = entries[entries.length - hops];
  if (!candidate || candidate.length > 64) return 'unknown';
  return candidate;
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
