import { after, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { cancelStaffBooking } from '@/server/staff-bookings';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await params;

    const booking = await cancelStaffBooking(session, id);
    after(() =>
      drainEmailOutbox({
        businessId: session.businessId,
        bookingId: booking.id,
      }),
    );
    return NextResponse.json(
      { booking },
      { headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'staff-bookings:cancel',
      method: 'POST',
      path: '/api/staff/bookings/[id]/cancel',
    });
  }
}
