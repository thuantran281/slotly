import type { BookingStatus, Prisma } from '@prisma/client';
import { withTenant } from '@/lib/db';
import {
  canChangeStatusNow,
  canStaffModifyBooking,
  canTransition,
} from '@/lib/booking-rules';
import { assertStylistAccess, type SessionUser } from '@/lib/auth';
import {
  bookingDetailSelect,
  cancellationEmails,
  rescheduleEmails,
  type BookingDetail,
} from '@/server/booking-notifications';
import { enqueueEmails } from '@/server/email-outbox';
import { isNoOverlapError } from '@/server/prisma-errors';
import {
  findRescheduleSlot,
  listRescheduleSlots,
} from '@/server/reschedule-slot';
import { tenantId } from '@/server/tenant';

export class StaffBookingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function forbidIfNotAllowed(
  session: SessionUser,
  stylist: { id: string; businessId: string },
) {
  try {
    assertStylistAccess(session, stylist);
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
  const businessId = tenantId(session);
  const where: Prisma.BookingWhereInput = { businessId };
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

  const bookings = await withTenant(businessId, (tx) =>
    tx.booking.findMany({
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
    }),
  );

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
  const businessId = tenantId(session);
  return withTenant(businessId, async (tx) => {
    const booking = await tx.booking.findFirst({
      where: { id: bookingId, businessId },
      select: {
        id: true,
        stylistId: true,
        status: true,
        startsAt: true,
        stylist: { select: { id: true, businessId: true } },
      },
    });
    if (!booking) {
      throw new StaffBookingError(404, 'Booking not found');
    }
    forbidIfNotAllowed(session, booking.stylist);
    if (!canTransition(booking.status, status)) {
      throw new StaffBookingError(
        409,
        `Cannot transition ${booking.status} to ${status}`,
      );
    }
    if (!canChangeStatusNow({ status, startsAt: booking.startsAt, now })) {
      throw new StaffBookingError(409, "This booking hasn't started yet");
    }

    const result = await tx.booking.updateMany({
      where: { id: booking.id, businessId },
      data: { status },
    });
    if (result.count === 0) {
      throw new StaffBookingError(404, 'Booking not found');
    }
    return { id: booking.id, status };
  });
}

async function findBookingForChange(
  session: SessionUser,
  bookingId: string,
): Promise<BookingDetail> {
  const businessId = tenantId(session);
  const booking = await withTenant(businessId, (tx) =>
    tx.booking.findFirst({
      where: { id: bookingId, businessId },
      select: bookingDetailSelect,
    }),
  );
  if (!booking) {
    throw new StaffBookingError(404, 'Booking not found');
  }
  forbidIfNotAllowed(session, booking.stylist);
  return booking;
}

/**
 * Slots the reschedule dialog may offer for one booking. Authorizes the same
 * way as the mutation and excludes the booking itself so its current window
 * does not hide valid target times.
 */
export async function listStaffRescheduleSlots(
  session: SessionUser,
  bookingId: string,
  params: { from: Date; to: Date; now?: Date },
): Promise<string[]> {
  const existing = await findBookingForChange(session, bookingId);
  if (existing.status !== 'CONFIRMED' && existing.status !== 'PENDING') {
    throw new StaffBookingError(409, 'Only active bookings can be rescheduled');
  }
  const now = params.now ?? new Date();
  if (
    !canStaffModifyBooking({
      status: existing.status,
      startsAt: existing.startsAt,
      now,
    })
  ) {
    throw new StaffBookingError(409, 'Booking has already started');
  }

  const result = await listRescheduleSlots({
    bookingId: existing.id,
    businessId: existing.businessId,
    stylistId: existing.stylistId,
    service: existing.service,
    timezone: existing.business.timezone,
    from: params.from,
    to: params.to,
    now,
  });
  if (!result.ok) {
    throw new StaffBookingError(result.status, result.message);
  }
  return result.slots.map((slot) => slot.startsAt.toISOString());
}

export interface StaffBookingChangeView {
  id: string;
  status: BookingStatus;
  startsAt: string;
  endsAt: string;
  cancelledAt: string | null;
  cancelledByUserId: string | null;
  rescheduledAt: string | null;
  rescheduledByUserId: string | null;
  rescheduledFrom: string | null;
}

function toChangeView(booking: BookingDetail): StaffBookingChangeView {
  return {
    id: booking.id,
    status: booking.status,
    startsAt: booking.startsAt.toISOString(),
    endsAt: booking.endsAt.toISOString(),
    cancelledAt: booking.cancelledAt?.toISOString() ?? null,
    cancelledByUserId: booking.cancelledByUserId,
    rescheduledAt: booking.rescheduledAt?.toISOString() ?? null,
    rescheduledByUserId: booking.rescheduledByUserId,
    rescheduledFrom: booking.rescheduledFrom?.toISOString() ?? null,
  };
}

/**
 * Staff override cancellation: the owner can cancel any booking in the
 * business, a stylist only their own; the customer's 24-hour cutoff does not
 * apply, but a booking that has already started cannot be cancelled.
 */
export async function cancelStaffBooking(
  session: SessionUser,
  bookingId: string,
  now = new Date(),
): Promise<StaffBookingChangeView> {
  const businessId = tenantId(session);
  const existing = await findBookingForChange(session, bookingId);
  if (!canTransition(existing.status, 'CANCELLED')) {
    throw new StaffBookingError(409, 'Booking cannot be cancelled');
  }
  if (
    !canStaffModifyBooking({
      status: existing.status,
      startsAt: existing.startsAt,
      now,
    })
  ) {
    throw new StaffBookingError(409, 'Booking has already started');
  }

  const updated = await withTenant(businessId, async (tx) => {
    const result = await tx.booking.updateMany({
      where: {
        id: existing.id,
        businessId,
        status: { in: ['PENDING', 'CONFIRMED'] },
        startsAt: { gt: now },
      },
      data: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledByUserId: session.id,
      },
    });
    if (result.count === 0) {
      throw new StaffBookingError(409, 'Booking can no longer be cancelled');
    }

    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: existing.id },
      select: bookingDetailSelect,
    });
    await enqueueEmails(tx, businessId, cancellationEmails(booking));

    return booking;
  });

  return toChangeView(updated);
}

/**
 * Staff override reschedule: same permission and time guards as cancellation,
 * and the target time is re-checked through the shared slot engine before the
 * booking is moved. Both customer and staff notifications are queued with the
 * change; delivery is kicked by the route handler after the response.
 */
export async function rescheduleStaffBooking(
  session: SessionUser,
  bookingId: string,
  newStartsAt: Date,
  now = new Date(),
): Promise<StaffBookingChangeView> {
  const businessId = tenantId(session);
  const existing = await findBookingForChange(session, bookingId);
  if (Number.isNaN(newStartsAt.getTime())) {
    throw new StaffBookingError(400, 'Invalid startsAt');
  }
  if (existing.status !== 'CONFIRMED' && existing.status !== 'PENDING') {
    throw new StaffBookingError(409, 'Only active bookings can be rescheduled');
  }
  if (
    !canStaffModifyBooking({
      status: existing.status,
      startsAt: existing.startsAt,
      now,
    })
  ) {
    throw new StaffBookingError(409, 'Booking has already started');
  }

  const slotResult = await findRescheduleSlot({
    bookingId: existing.id,
    businessId: existing.businessId,
    stylistId: existing.stylistId,
    service: existing.service,
    timezone: existing.business.timezone,
    newStartsAt,
    now,
  });
  if (!slotResult.ok) {
    throw new StaffBookingError(slotResult.status, slotResult.message);
  }
  const slot = slotResult.slot;

  let updated: BookingDetail;
  try {
    updated = await withTenant(businessId, async (tx) => {
      const result = await tx.booking.updateMany({
        where: {
          id: existing.id,
          businessId,
          status: { in: ['PENDING', 'CONFIRMED'] },
          startsAt: { equals: existing.startsAt, gt: now },
        },
        data: {
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          blockedUntil: slot.blockedUntil,
          rescheduledAt: now,
          rescheduledByUserId: session.id,
          rescheduledFrom: existing.startsAt,
        },
      });
      if (result.count === 0) {
        throw new StaffBookingError(
          409,
          'Booking can no longer be rescheduled',
        );
      }

      const booking = await tx.booking.findUniqueOrThrow({
        where: { id: existing.id },
        select: bookingDetailSelect,
      });
      await enqueueEmails(
        tx,
        existing.businessId,
        rescheduleEmails(booking, existing.startsAt),
      );

      return booking;
    });
  } catch (error) {
    if (isNoOverlapError(error)) {
      throw new StaffBookingError(409, 'Slot no longer available');
    }
    throw error;
  }

  return toChangeView(updated);
}
