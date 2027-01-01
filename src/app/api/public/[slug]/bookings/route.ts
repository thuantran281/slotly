import { after } from 'next/server';
import { createBookingSchema } from '@/lib/schemas';
import { clientIp } from '@/lib/rate-limit';
import { createPublicBooking } from '@/server/bookings';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import {
  enforceRateLimit,
  firstBlocked,
  rateLimitedResponse,
} from '@/server/rate-limit';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  // Charge the caller before doing any work: a burst of malformed or
  // unavailable-slot requests is exactly the spam pattern we want to stop.
  const ip = clientIp(request);
  const ipBlocked = await firstBlocked([
    { key: `booking:ip:${ip}`, rule: { limit: 10, windowMs: HOUR } },
    { key: `booking:ip-day:${ip}`, rule: { limit: 30, windowMs: DAY } },
  ]);
  if (ipBlocked) return rateLimitedResponse(ipBlocked);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // The harm here is mail sent to a third party, so cap per recipient address
  // as well as per IP. A victim cannot be flooded by rotating through proxies.
  // Five, not three, so a customer retrying after a taken slot is not locked
  // out; every one of these attempts is still a capped email.
  const emailBlocked = await enforceRateLimit(
    `booking:email:${parsed.data.customer.email}`,
    { limit: 5, windowMs: HOUR },
  );
  if (!emailBlocked.allowed) return rateLimitedResponse(emailBlocked);

  try {
    const result = await createPublicBooking(slug, parsed.data);
    // Best-effort immediate delivery after the response is sent; the outbox
    // row and cron/dashboard retries remain the durable path.
    after(() => drainEmailOutbox({ bookingId: result.booking.id }));
    return Response.json(result, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:create',
      method: 'POST',
      path: '/api/public/[slug]/bookings',
    });
  }
}
