import { after } from 'next/server';
import { z } from 'zod';
import { rescheduleBookingByToken } from '@/server/manage-booking';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';

const rescheduleSchema = z.object({
  startsAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid ISO date')
    .transform((value) => new Date(value)),
});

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

  const parsed = rescheduleSchema.safeParse(body);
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
