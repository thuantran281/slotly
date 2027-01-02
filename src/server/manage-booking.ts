import type { BookingStatus } from '@prisma/client';
import { withAdmin, withTenant } from '@/lib/db';
import { canModifyBooking, canTransition } from '@/lib/booking-rules';
import {
  bookingDetailSelect,
  cancellationEmails,
  rescheduleEmails,
  type BookingDetail,
} from '@/server/booking-notifications';
import { enqueueEmails } from '@/server/email-outbox';
import { isNoOverlapError } from '@/server/prisma-errors';
import { findRescheduleSlot } from '@/server/reschedule-slot';

export class ManageBookingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface PublicBookingView {
  booking: {
    id: string;
    status: BookingStatus;
    startsAt: string;
    endsAt: string;
    blockedUntil: string;
    cancelToken: string;
    notes: string | null;
    cancelledAt: string | null;
    canModify: boolean;
    managePath: string;
  };
  customer: { name: string; email: string };
  service: {
    id: string;
    name: string;
    durationMin: number;
    priceCents: number;
  };
  stylist: { id: string; name: string; color: string };
  business: { id: string; slug: string; timezone: string; name: string };
}

function toView(booking: BookingDetail, now = new Date()): PublicBookingView {
  return {
    booking: {
      id: booking.id,
      status: booking.status,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      blockedUntil: booking.blockedUntil.toISOString(),
      cancelToken: booking.cancelToken,
      notes: booking.notes,
      cancelledAt: booking.cancelledAt?.toISOString() ?? null,
      canModify: canModifyBooking({
        status: booking.status,
        startsAt: booking.startsAt,
        now,
      }),
      managePath: `/b/${booking.cancelToken}`,
    },
    customer: {
      name: booking.customer.name,
      email: booking.customer.email,
    },
    service: {
      id: booking.service.id,
      name: booking.service.name,
      durationMin: booking.service.durationMin,
      priceCents: booking.service.priceCents,
    },
    stylist: {
      id: booking.stylist.id,
      name: booking.stylist.name,
      color: booking.stylist.color,
    },
    business: {
      id: booking.businessId,
      slug: booking.business.slug,
      timezone: booking.business.timezone,
      name: booking.business.name,
    },
  };
}

async function findByToken(token: string) {
  // The unguessable manage token authorizes a caller before its tenant is
  // known. Resolve only the tenant id with an explicit admin lookup, then load
  // the full booking through tenant-scoped RLS.
  const ref = await withAdmin((tx) =>
    tx.booking.findUnique({
      where: { cancelToken: token },
      select: { id: true, businessId: true },
    }),
  );
  if (!ref) throw new ManageBookingError(404, 'Booking not found');

  const booking = await withTenant(ref.businessId, (tx) =>
    tx.booking.findFirst({
      where: { id: ref.id, cancelToken: token },
      select: bookingDetailSelect,
    }),
  );
  if (!booking) throw new ManageBookingError(404, 'Booking not found');
  return booking;
}

export async function getBookingByToken(
  token: string,
  now = new Date(),
): Promise<PublicBookingView> {
  const booking = await findByToken(token);
  return toView(booking, now);
}

export async function cancelBookingByToken(
  token: string,
  now = new Date(),
): Promise<PublicBookingView> {
  const existing = await findByToken(token);
  if (!canTransition(existing.status, 'CANCELLED')) {
    throw new ManageBookingError(409, 'Booking cannot be cancelled');
  }
  if (
    !canModifyBooking({
      status: existing.status,
      startsAt: existing.startsAt,
      now,
    })
  ) {
    throw new ManageBookingError(409, 'Booking can no longer be changed');
  }

  // The status change and its notifications commit together.
  const updated = await withTenant(existing.businessId, async (tx) => {
    const booking = await tx.booking.update({
      where: { id: existing.id },
      data: { status: 'CANCELLED', cancelledAt: now },
      select: bookingDetailSelect,
    });

    await enqueueEmails(tx, booking.businessId, cancellationEmails(booking));

    return booking;
  });

  // Delivery is kicked after the response is sent by the route handler; a lost
  // kick or provider failure stays queued for the retry/cron safety nets. The
  // cancellation itself is already committed.
  return toView(updated, now);
}

export async function rescheduleBookingByToken(
  token: string,
  newStartsAt: Date,
  now = new Date(),
): Promise<PublicBookingView> {
  if (Number.isNaN(newStartsAt.getTime()))
    throw new ManageBookingError(400, 'Invalid startsAt');

  const existing = await findByToken(token);
  if (
    !canModifyBooking({
      status: existing.status,
      startsAt: existing.startsAt,
      now,
    })
  ) {
    throw new ManageBookingError(409, 'Booking can no longer be changed');
  }
  if (existing.status !== 'CONFIRMED' && existing.status !== 'PENDING') {
    throw new ManageBookingError(
      409,
      'Only active bookings can be rescheduled',
    );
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
    throw new ManageBookingError(slotResult.status, slotResult.message);
  }
  const slot = slotResult.slot;

  let updated: BookingDetail;
  try {
    updated = await withTenant(existing.businessId, async (tx) => {
      const booking = await tx.booking.update({
        where: { id: existing.id },
        data: {
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          blockedUntil: slot.blockedUntil,
          rescheduledAt: now,
          rescheduledByUserId: null,
          rescheduledFrom: existing.startsAt,
        },
        select: bookingDetailSelect,
      });

      await enqueueEmails(
        tx,
        booking.businessId,
        rescheduleEmails(booking, existing.startsAt),
      );

      return booking;
    });
  } catch (error) {
    if (isNoOverlapError(error))
      throw new ManageBookingError(409, 'Slot no longer available');
    throw error;
  }

  // Delivery is kicked after the response is sent by the route handler; a lost
  // kick or provider failure stays queued for the retry/cron safety nets. The
  // reschedule itself is already committed.
  return toView(updated, now);
}
