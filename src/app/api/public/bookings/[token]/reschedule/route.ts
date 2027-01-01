import { after } from 'next/server';
import { rescheduleBookingSchema } from '@/lib/schemas';
import { rescheduleBookingByToken } from '@/server/manage-booking';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = rescheduleBookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid request', details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const result = await rescheduleBookingByToken(token, parsed.data.startsAt);
    after(() => drainEmailOutbox({ bookingId: result.booking.id }));
    return Response.json(result);
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:reschedule',
      method: 'POST',
      path: '/api/public/bookings/[token]/reschedule',
    });
  }
}
