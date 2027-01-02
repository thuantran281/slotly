import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { withTenant } from '@/lib/db';
import { SESSION_COOKIE, SESSION_MAX_AGE_SECONDS } from '@/lib/session-cookie';
import {
  MIN_SESSION_SECRET_LENGTH,
  validateSessionSecret,
  sessionSecretKey,
} from '@/lib/session-secret';

export {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  MIN_SESSION_SECRET_LENGTH,
  validateSessionSecret,
};

const SESSION_TTL = '7d';

export type Role = 'OWNER' | 'STYLIST';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  businessId: string;
  stylistId: string | null;
  /** Must match `User.sessionVersion` or the session is revoked. */
  sessionVersion: number;
};

export class AuthError extends Error {
  status: 401 | 403;
  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
  }
}

export async function createSessionToken(user: SessionUser) {
  return new SignJWT({
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.businessId,
    stylistId: user.stylistId,
    sessionVersion: user.sessionVersion,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(SESSION_TTL)
    .sign(sessionSecretKey());
}

export async function readSessionToken(
  token: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, sessionSecretKey(), {
      algorithms: ['HS256'],
    });
    const role = payload.role;
    if (role !== 'OWNER' && role !== 'STYLIST') return null;
    if (
      typeof payload.id !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.name !== 'string' ||
      typeof payload.businessId !== 'string' ||
      payload.businessId.length === 0 ||
      typeof payload.sessionVersion !== 'number' ||
      !Number.isInteger(payload.sessionVersion) ||
      payload.sessionVersion < 0
    ) {
      return null;
    }
    return {
      id: payload.id,
      email: payload.email,
      name: payload.name,
      role,
      businessId: payload.businessId,
      stylistId:
        typeof payload.stylistId === 'string' ? payload.stylistId : null,
      sessionVersion: payload.sessionVersion,
    };
  } catch {
    return null;
  }
}

/**
 * Revalidates a signed token against the staff row. Reading the current role,
 * business, stylist link, and sessionVersion from the database means a deleted
 * user, a session-version bump, or a role/tenant change takes effect on the
 * next request even though the JWT itself has not expired.
 */
export async function verifySessionUser(
  session: SessionUser,
): Promise<SessionUser | null> {
  const user = await withTenant(session.businessId, (tx) =>
    tx.user.findUnique({
      where: { id: session.id },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        businessId: true,
        stylistId: true,
        sessionVersion: true,
      },
    }),
  );
  if (!user || user.sessionVersion !== session.sessionVersion) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    businessId: user.businessId,
    stylistId: user.stylistId ?? null,
    sessionVersion: user.sessionVersion,
  };
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const parsed = await readSessionToken(token);
  if (!parsed) return null;
  return verifySessionUser(parsed);
}

export async function requireSession(): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new AuthError(401, 'Unauthorized');
  return session;
}

export async function requireRole(role: Role): Promise<SessionUser> {
  const session = await requireSession();
  if (session.role !== role) throw new AuthError(403, 'Forbidden');
  return session;
}

export async function requireOwner(): Promise<SessionUser> {
  return requireRole('OWNER');
}

export function assertOwner(session: SessionUser): void {
  if (session.role !== 'OWNER') throw new AuthError(403, 'Forbidden');
}

/**
 * Pure authorization check. Callers pass the stylist's tenant so an OWNER of
 * business A can never authorize a stylist row belonging to business B.
 */
export function canAccessStylist(
  session: SessionUser,
  stylist: { id: string; businessId: string },
): boolean {
  if (stylist.businessId !== session.businessId) return false;
  if (session.role === 'OWNER') return true;
  return session.stylistId === stylist.id;
}

export function assertStylistAccess(
  session: SessionUser,
  stylist: { id: string; businessId: string },
): void {
  if (!canAccessStylist(session, stylist)) {
    throw new AuthError(403, 'Forbidden');
  }
}
