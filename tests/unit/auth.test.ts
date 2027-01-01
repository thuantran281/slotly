import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import {
  canAccessStylist,
  createSessionToken,
  readSessionToken,
  type SessionUser,
} from '../../src/lib/auth';
import {
  MIN_SESSION_SECRET_LENGTH,
  validateSessionSecret,
} from '../../src/lib/session-secret';

const SECRET = 'test-session-secret-at-least-32-characters-long';
const previousSecret = process.env.SESSION_SECRET;

const user: SessionUser = {
  id: 'user-1',
  email: 'owner@example.com',
  name: 'Owner',
  role: 'OWNER',
  businessId: 'business-1',
  stylistId: null,
  sessionVersion: 2,
};

beforeEach(() => {
  process.env.SESSION_SECRET = SECRET;
});

afterEach(() => {
  if (previousSecret === undefined) delete process.env.SESSION_SECRET;
  else process.env.SESSION_SECRET = previousSecret;
});

describe('validateSessionSecret', () => {
  it('rejects missing and short secrets', () => {
    expect(validateSessionSecret(undefined)).toContain('not set');
    expect(validateSessionSecret('')).toContain('not set');
    expect(
      validateSessionSecret('x'.repeat(MIN_SESSION_SECRET_LENGTH - 1)),
    ).toContain('at least');
  });

  it('accepts a strong secret', () => {
    expect(
      validateSessionSecret('x'.repeat(MIN_SESSION_SECRET_LENGTH)),
    ).toBeNull();
  });
});

describe('session tokens', () => {
  it('round-trips claims including the session version', async () => {
    const token = await createSessionToken(user);
    const parsed = await readSessionToken(token);
    expect(parsed).toEqual(user);
  });

  it('rejects tokens signed with another algorithm', async () => {
    const token = await new SignJWT({ ...user })
      .setProtectedHeader({ alg: 'HS384' })
      .setIssuedAt()
      .setExpirationTime('7d')
      .sign(new TextEncoder().encode(SECRET));

    await expect(readSessionToken(token)).resolves.toBeNull();
  });

  it('rejects tokens without a session version', async () => {
    const { sessionVersion: _omit, ...legacy } = user;
    const token = await new SignJWT({ ...legacy })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('7d')
      .sign(new TextEncoder().encode(SECRET));

    await expect(readSessionToken(token)).resolves.toBeNull();
  });
});

describe('canAccessStylist', () => {
  it('requires matching tenant ownership before role checks', () => {
    const otherTenantStylist = { id: 'stylist-b', businessId: 'business-2' };
    const ownStylist = { id: 'stylist-a', businessId: 'business-1' };

    expect(canAccessStylist(user, otherTenantStylist)).toBe(false);
    expect(canAccessStylist(user, ownStylist)).toBe(true);

    const stylistSession: SessionUser = {
      ...user,
      role: 'STYLIST',
      stylistId: 'stylist-a',
    };
    expect(canAccessStylist(stylistSession, ownStylist)).toBe(true);
    expect(
      canAccessStylist(stylistSession, {
        id: 'stylist-a',
        businessId: 'business-2',
      }),
    ).toBe(false);
    expect(
      canAccessStylist(stylistSession, {
        id: 'stylist-a2',
        businessId: 'business-1',
      }),
    ).toBe(false);
  });
});
