import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSession } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { POST as logoutPOST } from '../../src/app/api/auth/logout/route';
import { GET as meGET } from '../../src/app/api/auth/me/route';

vi.mock('@/lib/auth', () => ({
  getSession: vi.fn(),
  SESSION_COOKIE: 'slotly_session',
}));

vi.mock('@/lib/db', () => ({
  prisma: { user: { update: vi.fn() } },
}));

const mockedGetSession = vi.mocked(getSession);
const updateUser = vi.mocked(prisma.user.update);

const session = {
  id: 'user-1',
  email: 'owner@example.com',
  name: 'Owner',
  role: 'OWNER' as const,
  businessId: 'business-1',
  stylistId: null,
  sessionVersion: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/auth/logout', () => {
  it('revokes the session version and clears the cookie', async () => {
    mockedGetSession.mockResolvedValue(session);
    updateUser.mockResolvedValue({} as never);

    const response = await logoutPOST();

    expect(response.status).toBe(200);
    expect(updateUser).toHaveBeenCalledWith({
      where: { id: 'user-1' },
      data: { sessionVersion: { increment: 1 } },
    });
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('slotly_session=;');
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toContain('Path=/');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('still clears the cookie when revocation fails', async () => {
    mockedGetSession.mockResolvedValue(session);
    updateUser.mockRejectedValue(new Error('database down'));

    const response = await logoutPOST();

    expect(response.status).toBe(200);
    expect(response.headers.get('set-cookie')).toContain('slotly_session=;');
  });

  it('clears the cookie when there is no session', async () => {
    mockedGetSession.mockResolvedValue(null);

    const response = await logoutPOST();

    expect(response.status).toBe(200);
    expect(updateUser).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toContain('slotly_session=;');
  });
});

describe('GET /api/auth/me', () => {
  it('emits no-store and noindex for both authenticated and anonymous responses', async () => {
    mockedGetSession.mockResolvedValue(null);
    const anonymous = await meGET();
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('cache-control')).toBe('no-store');
    expect(anonymous.headers.get('x-robots-tag')).toBe('noindex');

    mockedGetSession.mockResolvedValue(session);
    const authed = await meGET();
    expect(authed.status).toBe(200);
    expect(await authed.json()).toEqual({ user: session });
    expect(authed.headers.get('cache-control')).toBe('no-store');
    expect(authed.headers.get('x-robots-tag')).toBe('noindex');
  });
});
