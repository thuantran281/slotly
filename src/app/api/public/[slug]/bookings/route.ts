import { after } from 'next/server';
import { createBookingSchema } from '@/lib/schemas';
import { clientIp } from '@/lib/rate-limit';
import {
  PUBLIC_BOOKING_EMAIL_HOURLY_LIMIT,
  publicBookingEmailKey,
  publicBookingIpChecks,
} from '@/lib/rate-limit-keys';
import { createPublicBooking } from '@/server/bookings';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';
import {
  enforceRateLimit,
  firstBlocked,
  rateLimitedResponse,
} from '@/server/rate-limit';
import { findTenantBySlug } from '@/server/tenant';

const HOUR = 60 * 60_000;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const tenant = await findTenantBySlug(slug);
  if (!tenant) {
    return Response.json(
      { error: 'Business not found' },
      { status: 404, headers: noStoreHeaders() },
    );
  }

  // Charge the caller before doing any work: a burst of malformed or
  // unavailable-slot requests is exactly the spam pattern we want to stop.
  // Every key is namespaced by tenant so one salon's traffic never exhausts
  // another salon's limit for the same IP or email.
  const ip = clientIp(request);
  const ipBlocked = await firstBlocked(publicBookingIpChecks(tenant.id, ip));
  if (ipBlocked) return rateLimitedResponse(ipBlocked);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  // The harm here is mail sent to a third party, so cap per recipient address
  // as well as per IP. A victim cannot be flooded by rotating through proxies.
  // Five, not three, so a customer retrying after a taken slot is not locked
  // out; every one of these attempts is still a capped email.
  const emailBlocked = await enforceRateLimit(
    publicBookingEmailKey(tenant.id, parsed.data.customer.email),
    { limit: PUBLIC_BOOKING_EMAIL_HOURLY_LIMIT, windowMs: HOUR },
  );
  if (!emailBlocked.allowed) return rateLimitedResponse(emailBlocked);

  try {
    const result = await createPublicBooking(slug, parsed.data);
    // Best-effort immediate delivery after the response is sent; the outbox
    // row and cron/dashboard retries remain the durable path.
    after(() =>
      drainEmailOutbox({
        businessId: tenant.id,
        bookingId: result.booking.id,
      }),
    );
    return Response.json(result, {
      status: 201,
      headers: noStoreHeaders({ private: true }),
    });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:create',
      method: 'POST',
      path: '/api/public/[slug]/bookings',
    });
  }
}
