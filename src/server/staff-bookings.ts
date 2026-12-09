import { prisma } from '@/lib/db';
import { canChangeStatusNow, canTransition } from '@/lib/booking-rules';
import { assertStylistAccess, type SessionUser } from '@/lib/auth';

export class StaffBookingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function forbidIfNotAllowed(session: SessionUser, stylistId: string) {
  try {
    assertStylistAccess(session, stylistId);
  } catch {
    throw new StaffBookingError(403, 'Forbidden');
  }
}

export async function listStaffBookings(
  session: SessionUser,
  params: {
    from?: Date;
    to?: Date;
    stylistId?: string;
    status?:
      | 'PENDING'
      | 'CONFIRMED'
      | 'IN_PROGRESS'
      | 'CANCELLED'
      | 'COMPLETED'
      | 'NO_SHOW';
  },
) {
  const where: any = { businessId: session.businessId };
  if (params.from || params.to) {
    where.startsAt = {};
    if (params.from) where.startsAt.gte = params.from;
    if (params.to) where.startsAt.lt = params.to;
  }
  if (params.status) where.status = params.status;

  if (session.role === 'STYLIST') {
    if (!session.stylistId)
      throw new StaffBookingError(403, 'Stylist account not linked');
    where.stylistId = session.stylistId;
  } else if (params.stylistId) {
    where.stylistId = params.stylistId;
  }

  const bookings = await prisma.booking.findMany({
    where,
    orderBy: { startsAt: 'asc' },
    select: {
      id: true,
      status: true,
      startsAt: true,
      endsAt: true,
      notes: true,
      customer: { select: { name: true, email: true } },
      service: { select: { name: true } },
      stylist: { select: { id: true, name: true, color: true } },
    },
  });

  return bookings.map((b) => ({
    ...b,
    startsAt: b.startsAt.toISOString(),
    endsAt: b.endsAt.toISOString(),
  }));
}

export async function updateStaffBookingStatus(
  session: SessionUser,
  bookingId: string,
  status: 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW',
  now = new Date(),
) {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      businessId: true,
      stylistId: true,
      status: true,
      startsAt: true,
    },
  });
  if (!booking || booking.businessId !== session.businessId) {
    throw new StaffBookingError(404, 'Booking not found');
  }
  forbidIfNotAllowed(session, booking.stylistId);
  if (!canTransition(booking.status, status)) {
    throw new StaffBookingError(
      409,
      `Cannot transition ${booking.status} to ${status}`,
    );
  }
  if (!canChangeStatusNow({ status, startsAt: booking.startsAt, now })) {
    throw new StaffBookingError(409, "This booking hasn't started yet");
  }

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: { status },
    select: { id: true, status: true },
  });
  return updated;
}
