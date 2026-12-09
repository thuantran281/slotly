import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { updateStaffBookingStatus } from '@/server/staff-bookings';
import { apiErrorResponse } from '@/server/api-error';

const schema = z.object({
  status: z.enum(['IN_PROGRESS', 'COMPLETED', 'NO_SHOW']),
});

export async function PATCH(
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
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

    const booking = await updateStaffBookingStatus(
      session,
      id,
      parsed.data.status,
    );
    return NextResponse.json({ booking });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'staff-bookings:status',
      method: 'PATCH',
      path: '/api/staff/bookings/[id]',
    });
  }
}
