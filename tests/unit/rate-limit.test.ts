import { describe, expect, it } from 'vitest';
import {
  clientIp,
  consume,
  MemoryRateLimitStore,
  windowFor,
} from '../../src/lib/rate-limit';

const MINUTE = 60_000;

describe('windowFor', () => {
  it('aligns the start of the window down to a boundary', () => {
    const window = windowFor('k', MINUTE, new Date('2026-12-01T12:34:56.789Z'));
    expect(window.windowStart.toISOString()).toBe('2026-12-01T12:34:00.000Z');
    expect(window.expiresAt.toISOString()).toBe('2026-12-01T12:35:00.000Z');
  });

  it('keeps an exact boundary at the start of the window', () => {
    const window = windowFor('k', MINUTE, new Date('2026-12-01T12:35:00.000Z'));
    expect(window.windowStart.toISOString()).toBe('2026-12-01T12:35:00.000Z');
  });

  it('rejects a non-positive window', () => {
    expect(() => windowFor('k', 0, new Date())).toThrow(RangeError);
  });
});

describe('consume', () => {
  const rule = { limit: 2, windowMs: MINUTE };
  const now = new Date('2026-12-01T12:00:00.000Z');

  it('allows exactly `limit` requests and blocks the next', async () => {
    const store = new MemoryRateLimitStore();

    expect((await consume(store, 'k', rule, now)).allowed).toBe(true);
    expect((await consume(store, 'k', rule, now)).allowed).toBe(true);

    const blocked = await consume(store, 'k', rule, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it('reports the remaining budget without going negative', async () => {
    const store = new MemoryRateLimitStore();

    expect(
      (await consume(store, 'k', { limit: 3, windowMs: MINUTE }, now))
        .remaining,
    ).toBe(2);
    expect(
      (await consume(store, 'k', { limit: 3, windowMs: MINUTE }, now))
        .remaining,
    ).toBe(1);

    await consume(store, 'k', { limit: 3, windowMs: MINUTE }, now);
    expect(
      (await consume(store, 'k', { limit: 3, windowMs: MINUTE }, now))
        .remaining,
    ).toBe(0);
  });

  it('resets once the window rolls over', async () => {
    const store = new MemoryRateLimitStore();
    await consume(store, 'k', { limit: 1, windowMs: MINUTE }, now);
    expect(
      (await consume(store, 'k', { limit: 1, windowMs: MINUTE }, now)).allowed,
    ).toBe(false);

    const nextWindow = new Date('2026-12-01T12:01:00.000Z');
    expect(
      (await consume(store, 'k', { limit: 1, windowMs: MINUTE }, nextWindow))
        .allowed,
    ).toBe(true);
  });

  it('computes Retry-After from the time left in the window', async () => {
    const store = new MemoryRateLimitStore();
    const result = await consume(
      store,
      'k',
      { limit: 5, windowMs: MINUTE },
      new Date('2026-12-01T12:00:30.000Z'),
    );
    expect(result.retryAfterSec).toBe(30);
  });

  it('keeps separate counters per key', async () => {
    const store = new MemoryRateLimitStore();
    await consume(store, 'ip:a', { limit: 1, windowMs: MINUTE }, now);
    expect(
      (await consume(store, 'ip:a', { limit: 1, windowMs: MINUTE }, now))
        .allowed,
    ).toBe(false);
    expect(
      (await consume(store, 'ip:b', { limit: 1, windowMs: MINUTE }, now))
        .allowed,
    ).toBe(true);
  });

  it('can be cleared, which is how a good login forgives prior failures', async () => {
    const store = new MemoryRateLimitStore();
    const window = windowFor('k', MINUTE, now);

    await consume(store, 'k', { limit: 1, windowMs: MINUTE }, now);
    await store.reset(window);

    expect(
      (await consume(store, 'k', { limit: 1, windowMs: MINUTE }, now)).allowed,
    ).toBe(true);
  });
});

describe('clientIp', () => {
  it('prefers the edge-provided x-real-ip', () => {
    const request = new Request('http://localhost/api', {
      headers: {
        'x-real-ip': '198.51.100.7',
        'x-forwarded-for': '203.0.113.9, 70.41.3.18',
      },
    });
    expect(clientIp(request)).toBe('198.51.100.7');
  });

  it('falls back to the first forwarded address', () => {
    const request = new Request('http://localhost/api', {
      headers: { 'x-forwarded-for': '203.0.113.9, 70.41.3.18' },
    });
    expect(clientIp(request)).toBe('203.0.113.9');
  });

  it('uses a shared bucket when no address is available', () => {
    expect(clientIp(new Request('http://localhost/api'))).toBe('unknown');
  });
});
