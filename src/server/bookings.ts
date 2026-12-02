import { randomUUID } from "node:crypto";
import { Prisma, type Booking, type BookingStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getAvailableSlots } from "@/lib/slots";
import { businessZone } from "@/lib/timezone";
import type { CreateBookingInput } from "@/lib/schemas";
import {
  sendBookingConfirmation,
  sendStaffBookingNotification,
} from "@/server/email";
import { reportError } from "@/server/report-error";
import { DateTime } from "luxon";

export class BookingError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface CreateBookingResult {
  booking: {
    id: string;
    status: BookingStatus;
    startsAt: string;
    endsAt: string;
    blockedUntil: string;
    cancelToken: string;
    managePath: string;
  };
}

function isNoOverlapError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === "P2004") return true;
  if (error.code === "P2034") return true;
  // Postgres exclusion violations surface as P2010/raw or other codes depending on Prisma version.
  const meta = JSON.stringify(error.meta ?? "").toLowerCase();
  const message = error.message.toLowerCase();
  return (
    meta.includes("no_overlap") ||
    meta.includes("23p01") ||
    message.includes("no_overlap") ||
    message.includes("exclusion")
  );
}

function sameInstant(a: Date, b: Date): boolean {
  return a.getTime() === b.getTime();
}

export async function createPublicBooking(
  slug: string,
  input: CreateBookingInput,
  now = new Date(),
): Promise<CreateBookingResult> {
  const business = await prisma.business.findUnique({
    where: { slug },
    select: {
      id: true,
      name: true,
      timezone: true,
      users: {
        where: { role: "OWNER" },
        select: { email: true },
      },
    },
  });
  if (!business) throw new BookingError(404, "Business not found");

  const startsAt = input.startsAt;
  if (Number.isNaN(startsAt.getTime())) {
    throw new BookingError(400, "Invalid startsAt");
  }

  const [service, stylist] = await Promise.all([
    prisma.service.findFirst({
      where: { id: input.serviceId, businessId: business.id, isActive: true },
      select: {
        id: true,
        name: true,
        durationMin: true,
        bufferAfterMin: true,
        priceCents: true,
      },
    }),
    prisma.stylist.findFirst({
      where: { id: input.stylistId, businessId: business.id, isActive: true },
      select: {
        id: true,
        name: true,
        services: { where: { serviceId: input.serviceId }, select: { serviceId: true } },
        availability: { select: { weekday: true, startTime: true, endTime: true } },
        user: { select: { email: true } },
      },
    }),
  ]);

  if (!service || !stylist) {
    throw new BookingError(404, "Service or stylist not found");
  }
  if (stylist.services.length === 0) {
    throw new BookingError(409, "Stylist does not offer this service");
  }

  const endsAt = new Date(startsAt.getTime() + service.durationMin * 60_000);
  const blockedUntil = new Date(
    endsAt.getTime() + service.bufferAfterMin * 60_000,
  );

  const zone = businessZone(business.timezone);
  const dayStart = DateTime.fromJSDate(startsAt, { zone }).startOf("day");
  if (!dayStart.isValid) throw new BookingError(400, "Invalid startsAt");
  const rangeStart = dayStart.toJSDate();
  const rangeEnd = dayStart.plus({ days: 1 }).toJSDate();

  const [bookings, timeOff] = await Promise.all([
    prisma.booking.findMany({
      where: {
        stylistId: stylist.id,
        status: { in: ["PENDING", "CONFIRMED"] },
        startsAt: { lt: rangeEnd },
        blockedUntil: { gt: rangeStart },
      },
      select: { startsAt: true, blockedUntil: true },
    }),
    prisma.timeOff.findMany({
      where: {
        stylistId: stylist.id,
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
      },
      select: { startsAt: true, endsAt: true },
    }),
  ]);

  const slots = getAvailableSlots({
    service: {
      durationMin: service.durationMin,
      bufferAfterMin: service.bufferAfterMin,
    },
    rules: stylist.availability.map((rule) => ({
      weekday: rule.weekday,
      startTime: rule.startTime,
      endTime: rule.endTime,
    })),
    bookings: bookings.map((booking) => ({
      startsAt: booking.startsAt,
      blockedUntil: booking.blockedUntil,
    })),
    timeOff: timeOff.map((window) => ({
      startsAt: window.startsAt,
      endsAt: window.endsAt,
    })),
    rangeStart,
    rangeEnd,
    now,
    timezone: business.timezone,
  });

  const matchingSlot = slots.find((slot) => sameInstant(slot.startsAt, startsAt));
  if (!matchingSlot) {
    throw new BookingError(409, "Slot no longer available");
  }

  // Use engine-computed ends/blocked to stay consistent with slot rules.
  const canonicalEndsAt = matchingSlot.endsAt;
  const canonicalBlockedUntil = matchingSlot.blockedUntil;

  const normalizedEmail = input.customer.email.trim().toLowerCase();

  let booking: Booking;
  try {
    booking = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.upsert({
        where: { email: normalizedEmail },
        update: {
          name: input.customer.name,
          phone: input.customer.phone ?? null,
        },
        create: {
          email: normalizedEmail,
          name: input.customer.name,
          phone: input.customer.phone ?? null,
        },
        select: { id: true },
      });

      return tx.booking.create({
        data: {
          businessId: business.id,
          stylistId: stylist.id,
          serviceId: service.id,
          customerId: customer.id,
          startsAt: matchingSlot.startsAt,
          endsAt: canonicalEndsAt,
          blockedUntil: canonicalBlockedUntil,
          status: "CONFIRMED",
          cancelToken: randomUUID(),
          notes: input.notes,
        },
      });
    });
  } catch (error) {
    if (isNoOverlapError(error)) {
      throw new BookingError(409, "Slot no longer available");
    }
    throw error;
  }

  const managePath = `/b/${booking.cancelToken}`;

  // The owner and the assigned stylist both get a heads-up. Dedupe so an owner
  // who also styles does not receive the same message twice.
  const staffRecipients = [
    ...new Set([
      ...business.users.map((user) => user.email),
      ...(stylist.user ? [stylist.user.email] : []),
    ]),
  ];

  const emailJobs: Array<{ source: string; run: () => Promise<void> }> = [
    {
      source: "booking:confirmation-email",
      run: () =>
        sendBookingConfirmation({
          bookingId: booking.id,
          to: normalizedEmail,
          customerName: input.customer.name,
          businessName: business.name,
          serviceName: service.name,
          stylistName: stylist.name,
          startsAt: booking.startsAt,
          timezone: business.timezone,
          managePath,
        }),
    },
    {
      source: "booking:staff-notification-email",
      run: () =>
        sendStaffBookingNotification({
          bookingId: booking.id,
          to: staffRecipients,
          customerName: input.customer.name,
          customerEmail: normalizedEmail,
          customerPhone: input.customer.phone ?? null,
          notes: input.notes ?? null,
          businessName: business.name,
          serviceName: service.name,
          stylistName: stylist.name,
          startsAt: booking.startsAt,
          timezone: business.timezone,
          dashboardPath: "/dashboard",
        }),
    },
  ];

  // Bookings stand even if email fails, but failures are visible in
  // monitoring. Only the booking id is sent: never an address or token.
  const results = await Promise.allSettled(emailJobs.map((job) => job.run()));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      void reportError({
        source: emailJobs[index].source,
        error: result.reason,
        detail: `booking ${booking.id}`,
      });
    }
  });

  return {
    booking: {
      id: booking.id,
      status: booking.status,
      startsAt: booking.startsAt.toISOString(),
      endsAt: booking.endsAt.toISOString(),
      blockedUntil: booking.blockedUntil.toISOString(),
      cancelToken: booking.cancelToken,
      managePath,
    },
  };
}
