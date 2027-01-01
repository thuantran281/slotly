import { beforeEach, describe, expect, it, vi } from 'vitest';
import { authenticateStaff } from '@/server/auth';
import { createSessionToken } from '@/lib/auth';
import {
  clearRateLimit,
  enforceRateLimit,
  rateLimitedResponse,
} from '@/server/rate-limit';
import { POST as loginPOST } from '../../src/app/api/auth/login/route';

vi.mock('@/server/auth', () => ({ authenticateStaff: vi.fn() }));
vi.mock('@/lib/auth', () => ({
  createSessionToken: vi.fn(async () => 'signed-token'),
  SESSION_COOKIE: 'slotly_session',
  SESSION_MAX_AGE_SECONDS: 7 * 24 * 60 * 60,
}));
vi.mock('@/lib/rate-limit', () => ({
  clientIp: vi.fn(() => '203.0.113.9'),
}));
vi.mock('@/server/rate-limit', () => ({
  clearRateLimit: vi.fn(async () => undefined),
  enforceRateLimit: vi.fn(async () => ({
    allowed: true,
    limit: 10,
    remaining: 9,
    resetAt: new Date('2027-01-01T00:15:00.000Z'),
    retryAfterSec: 900,
  })),
  rateLimitedResponse: vi.fn(),
}));

const mockedAuthenticate = vi.mocked(authenticateStaff);
const mockedCreateToken = vi.mocked(createSessionToken);
const mockedEnforce = vi.mocked(enforceRateLimit);
const mockedClear = vi.mocked(clearRateLimit);
const mockedRateLimited = vi.mocked(rateLimitedResponse);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/auth/login', () => {
  it('sets a hardened session cookie and no-store headers on success', async () => {
    mockedAuthenticate.mockResolvedValue({
      id: 'user-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'OWNER',
      businessId: 'business-1',
      stylistId: null,
      sessionVersion: 0,
    });

    const response = await loginPOST(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@example.com',
          password: 'password123',
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: { id: 'user-1', name: 'Owner', role: 'OWNER' },
    });
    expect(mockedCreateToken).toHaveBeenCalledTimes(1);
    expect(mockedClear).toHaveBeenCalledWith(
      'login:email:owner@example.com',
      15 * 60_000,
    );

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('slotly_session=signed-token');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('returns the rate-limited response without authenticating when blocked', async () => {
    const limited = new Response(JSON.stringify({ error: 'Too many' }), {
      status: 429,
    });
    mockedEnforce.mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: new Date('2027-01-01T00:15:00.000Z'),
      retryAfterSec: 900,
    });
    mockedRateLimited.mockReturnValueOnce(limited as never);

    const response = await loginPOST(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'owner@example.com',
          password: 'password123',
        }),
      }),
    );

    expect(response.status).toBe(429);
    expect(mockedRateLimited).toHaveBeenCalledTimes(1);
    expect(mockedAuthenticate).not.toHaveBeenCalled();
  });
});
