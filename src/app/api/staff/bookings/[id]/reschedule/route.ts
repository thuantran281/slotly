import { after, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { rescheduleBookingSchema } from '@/lib/schemas';
import { rescheduleStaffBooking } from '@/server/staff-bookings';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON body' },
        { status: 400, headers: noStoreHeaders({ private: true }) },
      );
    }
    const parsed = rescheduleBookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid request' },
        { status: 400, headers: noStoreHeaders({ private: true }) },
      );
    }

    const booking = await rescheduleStaffBooking(
      session,
      id,
      parsed.data.startsAt,
    );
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
      source: 'staff-bookings:reschedule',
      method: 'POST',
      path: '/api/staff/bookings/[id]/reschedule',
    });
  }
}
