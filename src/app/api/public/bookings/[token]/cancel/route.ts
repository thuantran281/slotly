import { cancelBookingByToken } from '@/server/manage-booking';
import { apiErrorResponse } from '@/server/api-error';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const result = await cancelBookingByToken(token);
    return Response.json(result);
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:cancel',
      method: 'POST',
      path: '/api/public/bookings/[token]/cancel',
    });
  }
}
