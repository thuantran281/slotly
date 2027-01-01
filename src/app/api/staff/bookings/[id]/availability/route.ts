import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { listStaffRescheduleSlots } from '@/server/staff-bookings';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

function parseDate(value: string | null) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const from = parseDate(searchParams.get('from'));
    const to = parseDate(searchParams.get('to'));
    if (!from || !to || to.getTime() <= from.getTime()) {
      return NextResponse.json(
        { error: 'Invalid date range' },
        { status: 400, headers: noStoreHeaders({ private: true }) },
      );
    }

    const slots = await listStaffRescheduleSlots(session, id, { from, to });
    return NextResponse.json(
      { slots },
      { headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'staff-bookings:availability',
      method: 'GET',
      path: '/api/staff/bookings/[id]/availability',
    });
  }
}
