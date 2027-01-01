import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { SESSION_COOKIE } from './lib/session-cookie';
import { sessionSecretKey } from './lib/session-secret';

type Payload = {
  id?: string;
  email?: string;
  name?: string;
  role?: string;
  stylistId?: string | null;
  businessId?: string;
  sessionVersion?: number;
};

async function readPayload(request: NextRequest): Promise<Payload | null> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, sessionSecretKey(), {
      algorithms: ['HS256'],
    });
    if (payload.role !== 'OWNER' && payload.role !== 'STYLIST') return null;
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
    return payload as Payload;
  } catch {
    return null;
  }
}

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
};

function unauthorizedApi() {
  return NextResponse.json(
    { error: 'Unauthorized' },
    { status: 401, headers: NO_STORE_HEADERS },
  );
}

function forbiddenApi() {
  return NextResponse.json(
    { error: 'Forbidden' },
    { status: 403, headers: NO_STORE_HEADERS },
  );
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
