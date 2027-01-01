import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateStaff } from '@/server/auth';
import {
  createSessionToken,
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
} from '@/lib/auth';
import { clientIp } from '@/lib/rate-limit';
import { noStoreHeaders } from '@/server/api-response';
import {
  clearRateLimit,
  enforceRateLimit,
  rateLimitedResponse,
} from '@/server/rate-limit';

const schema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const WINDOW_MS = 15 * 60_000;
/** Total attempts from one address, successful or not. */
const IP_LIMIT = 10;
/** Failed attempts against one account, from any address. */
const ACCOUNT_LIMIT = 5;

export async function POST(request: Request) {
  // Charge the caller before parsing, so malformed bodies cannot be used to
  // hammer the endpoint without touching the limiter.
  const ipLimit = await enforceRateLimit(`login:ip:${clientIp(request)}`, {
    limit: IP_LIMIT,
    windowMs: WINDOW_MS,
  });
  if (!ipLimit.allowed) return rateLimitedResponse(ipLimit);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: noStoreHeaders({ private: true }) },
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid credentials' },
      { status: 400, headers: noStoreHeaders({ private: true }) },
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const user = await authenticateStaff(email, parsed.data.password);

  if (!user) {
    // Count failures per account too, so many IPs cannot guess one password.
    // Unknown emails are counted the same way, so a 429 never reveals whether
    // the account exists.
    const accountLimit = await enforceRateLimit(`login:email:${email}`, {
      limit: ACCOUNT_LIMIT,
      windowMs: WINDOW_MS,
    });
    if (!accountLimit.allowed) return rateLimitedResponse(accountLimit);

    return NextResponse.json(
      { error: 'Invalid email or password' },
      { status: 401, headers: noStoreHeaders({ private: true }) },
    );
  }

  // A correct password clears the failure count for that account.
  await clearRateLimit(`login:email:${email}`, WINDOW_MS);

  const token = await createSessionToken(user);
  const res = NextResponse.json(
    { user: { id: user.id, name: user.name, role: user.role } },
    { headers: noStoreHeaders({ private: true }) },
  );
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
  return res;
}
