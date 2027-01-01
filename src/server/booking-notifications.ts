import type { Prisma } from '@prisma/client';
import {
  composeBookingCancellation,
  composeBookingReschedule,
  composeStaffBookingCancellation,
  composeStaffBookingReschedule,
  type ComposedEmail,
} from '@/server/email';
import { staffRecipientEmails } from '@/server/staff-recipients';

/**
 * Booking shape needed to authorize changes and render both customer and staff
 * notifications. Shared by the public manage flow and staff overrides.
 */
export const bookingDetailSelect = {
  id: true,
  businessId: true,
  stylistId: true,
  serviceId: true,
  status: true,
  startsAt: true,
  endsAt: true,
  blockedUntil: true,
  cancelToken: true,
  notes: true,
  cancelledAt: true,
  cancelledByUserId: true,
  rescheduledAt: true,
  rescheduledByUserId: true,
  rescheduledFrom: true,
  customer: {
    select: { name: true, email: true, phone: true },
  },
  service: {
    select: {
      id: true,
      name: true,
      durationMin: true,
      bufferAfterMin: true,
      priceCents: true,
    },
  },
  stylist: {
    select: {
      id: true,
      businessId: true,
      name: true,
      color: true,
      user: { select: { email: true } },
    },
  },
  business: {
    select: {
      slug: true,
      timezone: true,
      name: true,
      users: { where: { role: 'OWNER' }, select: { email: true } },
    },
  },
} as const;

export type BookingDetail = Prisma.BookingGetPayload<{
  select: typeof bookingDetailSelect;
}>;

function emailDetails(booking: BookingDetail) {
  return {
    bookingId: booking.id,
    to: booking.customer.email,
    customerName: booking.customer.name,
    businessName: booking.business.name,
    serviceName: booking.service.name,
    stylistName: booking.stylist.name,
    startsAt: booking.startsAt,
    timezone: booking.business.timezone,
  };
}

function staffEmailDetails(booking: BookingDetail) {
  return {
    bookingId: booking.id,
    to: staffRecipientEmails([
      ...booking.business.users.map((user) => user.email),
      booking.stylist.user?.email,
    ]),
    customerName: booking.customer.name,
    customerEmail: booking.customer.email,
    customerPhone: booking.customer.phone,
    notes: booking.notes,
    businessName: booking.business.name,
    serviceName: booking.service.name,
    stylistName: booking.stylist.name,
    startsAt: booking.startsAt,
    timezone: booking.business.timezone,
    dashboardPath: '/dashboard',
  };
}

/** Customer receipt plus staff notice when a booking is cancelled. */
export function cancellationEmails(booking: BookingDetail): ComposedEmail[] {
  return [
    composeBookingCancellation({
      ...emailDetails(booking),
      rebookPath: `/book/${booking.business.slug}`,
    }),
    composeStaffBookingCancellation(staffEmailDetails(booking)),
  ];
}

/** Customer notice plus staff notice when a booking is moved. */
export function rescheduleEmails(
  booking: BookingDetail,
  previousStartsAt: Date,
): ComposedEmail[] {
  return [
    composeBookingReschedule({
      ...emailDetails(booking),
      managePath: `/b/${booking.cancelToken}`,
      previousStartsAt,
    }),
    composeStaffBookingReschedule({
      ...staffEmailDetails(booking),
      previousStartsAt,
    }),
  ];
}
