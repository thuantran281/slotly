import { NextResponse } from 'next/server';
import { getSession, SESSION_COOKIE } from '@/lib/auth';
import { withTenant } from '@/lib/db';
import { noStoreHeaders } from '@/server/api-response';

/**
 * Clears the cookie and bumps the session version when a valid session is
 * present, so a copied token cannot keep working after logout.
 */
export async function POST() {
  try {
    const session = await getSession();
    if (session) {
      await withTenant(session.businessId, (tx) =>
        tx.user.update({
          where: { id: session.id },
          data: { sessionVersion: { increment: 1 } },
        }),
      );
    }
  } catch {
    // Logout must still clear the cookie if the database is unavailable.
  }

  const res = NextResponse.json(
    { ok: true },
    { headers: noStoreHeaders({ private: true }) },
  );
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
