import { after, NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { listStaffBookings } from '@/server/staff-bookings';
import { drainEmailOutbox } from '@/server/email-outbox';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

const ALLOWED_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'IN_PROGRESS',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
] as const;

function parseDate(value: string | null) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function parseStatus(value: string | null) {
  if (!value) return undefined;
  return (ALLOWED_STATUSES as readonly string[]).includes(value)
    ? (value as (typeof ALLOWED_STATUSES)[number])
    : undefined;
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    // Opening the dashboard also retries anything the outbox still owes, after
    // the response is sent, so a transient Resend outage heals without waiting
    // for the daily cron and without adding latency to the booking list.
    after(() => drainEmailOutbox({ limit: 5, businessId: session.businessId }));
    const { searchParams } = new URL(request.url);
    const bookings = await listStaffBookings(session, {
      from: parseDate(searchParams.get('from')),
      to: parseDate(searchParams.get('to')),
      stylistId: searchParams.get('stylistId') || undefined,
      status: parseStatus(searchParams.get('status')),
    });
    return NextResponse.json(
      { bookings },
      { headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'staff-bookings:list',
      method: 'GET',
      path: '/api/staff/bookings',
    });
  }
}
