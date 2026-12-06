import { Prisma, type BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { canModifyBooking, canTransition } from "@/lib/booking-rules";
import { getAvailableSlots } from "@/lib/slots";
import { businessZone } from "@/lib/timezone";
import {
  sendBookingCancellation,
  sendBookingReschedule,
  sendStaffBookingCancellation,
  sendStaffBookingReschedule,
} from "@/server/email";
import { runBestEffortEmails } from "@/server/email-jobs";
import { staffRecipientEmails } from "@/server/staff-recipients";
import { DateTime } from "luxon";

export class ManageBookingError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const bookingSelect = {
  id: true,
  status: true,
  startsAt: true,
  endsAt: true,
  blockedUntil: true,
  cancelToken: true,
  notes: true,
  cancelledAt: true,
  customer: {
    select: { name: true, email: true, phone: true },
  },
  service: { select: { id: true, name: true, durationMin: true, bufferAfterMin: true, priceCents: true } },
  stylist: {
    select: {
      id: true,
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
      users: { where: { role: "OWNER" }, select: { email: true } },
    },
  },
} as const;

type BookingRecord = Prisma.BookingGetPayload<{ select: typeof bookingSelect }>;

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
  service: { id: string; name: string; durationMin: number; priceCents: number };
  stylist: { id: string; name: string; color: string };
  business: { slug: string; timezone: string; name: string };
}

function toView(booking: BookingRecord, now = new Date()): PublicBookingView {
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
      canModify: canModifyBooking({ status: booking.status, startsAt: booking.startsAt, now }),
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
      slug: booking.business.slug,
      timezone: booking.business.timezone,
      name: booking.business.name,
    },
  };
}

async function findByToken(token: string) {
  const booking = await prisma.booking.findUnique({
    where: { cancelToken: token },
    select: bookingSelect,
  });
  if (!booking) throw new ManageBookingError(404, "Booking not found");
  return booking;
}

function emailDetails(booking: BookingRecord) {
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

function staffEmailDetails(booking: BookingRecord) {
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
    dashboardPath: "/dashboard",
  };
}

export async function getBookingByToken(token: string, now = new Date()): Promise<PublicBookingView> {
  const booking = await findByToken(token);
  return toView(booking, now);
}

export async function cancelBookingByToken(token: string, now = new Date()): Promise<PublicBookingView> {
  const existing = await findByToken(token);
  if (!canTransition(existing.status, "CANCELLED")) {
    throw new ManageBookingError(409, "Booking cannot be cancelled");
  }
  if (!canModifyBooking({ status: existing.status, startsAt: existing.startsAt, now })) {
    throw new ManageBookingError(409, "Booking can no longer be changed");
  }

  const updated = await prisma.booking.update({
    where: { id: existing.id },
    data: { status: "CANCELLED", cancelledAt: now },
    select: bookingSelect,
  });

  // The cancellation stands even if email fails. Both the customer and staff
  // are notified in parallel; failures are reported with only the booking id.
  await runBestEffortEmails(
    [
      {
        source: "booking:cancellation-email",
        run: () =>
          sendBookingCancellation({
            ...emailDetails(updated),
            rebookPath: `/book/${updated.business.slug}`,
          }),
      },
      {
        source: "booking:staff-cancellation-email",
        run: () => sendStaffBookingCancellation(staffEmailDetails(updated)),
      },
    ],
    updated.id,
  );

  return toView(updated, now);
}

function isNoOverlapError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2004" || error.code === "P2034") return true;
  const meta = JSON.stringify(error.meta ?? "").toLowerCase();
  const message = error.message.toLowerCase();
  return meta.includes("no_overlap") || meta.includes("23p01") || message.includes("no_overlap") || message.includes("exclusion");
}

function sameInstant(a: Date, b: Date) {
  return a.getTime() === b.getTime();
}

export async function rescheduleBookingByToken(
  token: string,
  newStartsAt: Date,
  now = new Date(),
): Promise<PublicBookingView> {
  if (Number.isNaN(newStartsAt.getTime())) throw new ManageBookingError(400, "Invalid startsAt");

  const existing = await findByToken(token);
  if (!canModifyBooking({ status: existing.status, startsAt: existing.startsAt, now })) {
    throw new ManageBookingError(409, "Booking can no longer be changed");
  }
  if (existing.status !== "CONFIRMED" && existing.status !== "PENDING") {
    throw new ManageBookingError(409, "Only active bookings can be rescheduled");
  }

  const service = existing.service;
  const stylist = await prisma.stylist.findUnique({
    where: { id: existing.stylist.id },
    select: {
      id: true,
      isActive: true,
      availability: { select: { weekday: true, startTime: true, endTime: true } },
    },
  });
  if (!stylist || !stylist.isActive) throw new ManageBookingError(409, "Stylist unavailable");

  const zone = businessZone(existing.business.timezone);
  const dayStart = DateTime.fromJSDate(newStartsAt, { zone }).startOf("day");
  if (!dayStart.isValid) throw new ManageBookingError(400, "Invalid startsAt");
  const rangeStart = dayStart.toJSDate();
  const rangeEnd = dayStart.plus({ days: 1 }).toJSDate();

  const [bookings, timeOff] = await Promise.all([
    prisma.booking.findMany({
      where: {
        stylistId: stylist.id,
        status: { in: ["PENDING", "CONFIRMED"] },
        id: { not: existing.id },
        startsAt: { lt: rangeEnd },
        blockedUntil: { gt: rangeStart },
      },
      select: { startsAt: true, blockedUntil: true },
    }),
    prisma.timeOff.findMany({
      where: { stylistId: stylist.id, startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } },
      select: { startsAt: true, endsAt: true },
    }),
  ]);

  const slots = getAvailableSlots({
    service: { durationMin: service.durationMin, bufferAfterMin: service.bufferAfterMin },
    rules: stylist.availability,
    bookings,
    timeOff,
    rangeStart,
    rangeEnd,
    now,
    timezone: existing.business.timezone,
  });

  const slot = slots.find((s) => sameInstant(s.startsAt, newStartsAt));
  if (!slot) throw new ManageBookingError(409, "Slot no longer available");

  let updated: BookingRecord;
  try {
    updated = await prisma.booking.update({
      where: { id: existing.id },
      data: {
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        blockedUntil: slot.blockedUntil,
      },
      select: bookingSelect,
    });
  } catch (error) {
    if (isNoOverlapError(error)) throw new ManageBookingError(409, "Slot no longer available");
    throw error;
  }

  // The reschedule stands even if email fails. Both the customer and staff are
  // notified in parallel; failures are reported with only the booking id.
  await runBestEffortEmails(
    [
      {
        source: "booking:reschedule-email",
        run: () =>
          sendBookingReschedule({
            ...emailDetails(updated),
            managePath: `/b/${updated.cancelToken}`,
            previousStartsAt: existing.startsAt,
          }),
      },
      {
        source: "booking:staff-reschedule-email",
        run: () =>
          sendStaffBookingReschedule({
            ...staffEmailDetails(updated),
            previousStartsAt: existing.startsAt,
          }),
      },
    ],
    updated.id,
  );

  return toView(updated, now);
}
