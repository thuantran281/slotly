import { getBookingByToken } from '@/server/manage-booking';
import { apiErrorResponse } from '@/server/api-error';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const result = await getBookingByToken(token);
    return Response.json(result);
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'public-bookings:token',
      method: 'GET',
      path: '/api/public/bookings/[token]',
    });
  }
}
