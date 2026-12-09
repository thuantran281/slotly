import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const SESSION_COOKIE = 'slotly_session';

type Payload = { role?: string; stylistId?: string | null };

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value) return null;
  return new TextEncoder().encode(value);
}

async function readPayload(request: NextRequest): Promise<Payload | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const key = secret();
  if (!token || !key) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    return payload as Payload;
  } catch {
    return null;
  }
}

function unauthorizedApi() {
  return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}

function forbiddenApi() {
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const payload = await readPayload(request);
  const authed = !!payload;
  const isApi = pathname.startsWith('/api/');

  if (pathname === '/login' && authed) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  const needsAuth =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/api/staff') ||
    pathname.startsWith('/api/services') ||
    pathname.startsWith('/api/stylists') ||
    pathname.startsWith('/api/bookings');

  if (needsAuth && !authed) {
    if (isApi) return unauthorizedApi();
    const url = new URL('/login', request.url);
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  // Owner-only management areas (staff booking status endpoint is handled separately in API)
  const ownerOnly =
    pathname.startsWith('/dashboard/services') ||
    pathname.startsWith('/dashboard/stylists') ||
    pathname.startsWith('/dashboard/availability') ||
    pathname.startsWith('/api/services') ||
    pathname.startsWith('/api/stylists');
  if (ownerOnly && payload?.role !== 'OWNER') {
    if (isApi) return forbiddenApi();
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/login',
    '/api/staff/:path*',
    '/api/services/:path*',
    '/api/stylists/:path*',
    '/api/bookings/:path*',
  ],
};
