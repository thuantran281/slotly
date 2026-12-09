import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

export const SESSION_COOKIE = 'slotly_session';

export type Role = 'OWNER' | 'STYLIST';

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  businessId: string;
  stylistId: string | null;
};

export class AuthError extends Error {
  status: 401 | 403;
  constructor(status: 401 | 403, message: string) {
    super(message);
    this.status = status;
  }
}

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error('SESSION_SECRET is not set');
  return new TextEncoder().encode(value);
}

export async function createSessionToken(user: SessionUser) {
  return new SignJWT({ ...user })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret());
}

export async function readSessionToken(
  token: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    const role = payload.role;
    if (role !== 'OWNER' && role !== 'STYLIST') return null;
    if (
      typeof payload.id !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.name !== 'string' ||
      typeof payload.businessId !== 'string'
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
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return readSessionToken(token);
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

export function canAccessStylist(
  session: SessionUser,
  stylistId: string,
): boolean {
  if (session.role === 'OWNER') return session.businessId.length > 0;
  return session.stylistId === stylistId;
}

export function assertStylistAccess(session: SessionUser, stylistId: string) {
  if (!canAccessStylist(session, stylistId)) {
    throw new AuthError(403, 'Forbidden');
  }
}
