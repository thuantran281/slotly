import { after } from 'next/server';
import { rescheduleBookingSchema } from '@/lib/schemas';
import { rescheduleBookingByToken } from '@/server/manage-booking';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: noStoreHeaders({ private: true }) },
    );
  }

  const parsed = rescheduleBookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 400, headers: noStoreHeaders({ private: true }) },
    );
  }

  try {
    const result = await rescheduleBookingByToken(token, parsed.data.startsAt);
    after(() =>
      drainEmailOutbox({
        businessId: result.business.id,
        bookingId: result.booking.id,
      }),
    );
    return Response.json(result, {
      headers: noStoreHeaders({ private: true }),
    });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:reschedule',
      method: 'POST',
      path: '/api/public/bookings/[token]/reschedule',
    });
  }
}
