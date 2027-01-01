import { after } from 'next/server';
import { cancelBookingByToken } from '@/server/manage-booking';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const result = await cancelBookingByToken(token);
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
      source: 'public-bookings:cancel',
      method: 'POST',
      path: '/api/public/bookings/[token]/cancel',
    });
  }
}
