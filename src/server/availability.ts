import { prisma } from "@/lib/db";
import { getAvailableSlots } from "@/lib/slots";
import { businessZone } from "@/lib/timezone";
import { ACTIVE_STATUSES } from "@/lib/booking-rules";

export interface AvailabilityInput {
  slug: string;
  stylistId: string;
  serviceId: string;
  from: Date;
  to: Date;
  tz?: string;
  /** Injected for deterministic server tests. */
  now?: Date;
}

/**
 * Loads the DB state for one stylist + service, then delegates to the pure
 * slot engine. Returns null when the business/stylist/service doesn't exist.
 */
export async function getAvailability(input: AvailabilityInput) {
  const business = await prisma.business.findUnique({
    where: { slug: input.slug },
    select: { id: true, timezone: true },
  });
  if (!business) return null;

  const service = await prisma.service.findFirst({
    where: { id: input.serviceId, businessId: business.id, isActive: true },
    select: { durationMin: true, bufferAfterMin: true },
  });
  if (!service) return null;

  const stylist = await prisma.stylist.findFirst({
    where: { id: input.stylistId, businessId: business.id, isActive: true },
    select: {
      services: { where: { serviceId: input.serviceId }, select: { serviceId: true } },
      availability: {
        select: { weekday: true, startTime: true, endTime: true },
      },
      timeOff: {
        where: { startsAt: { lt: input.to }, endsAt: { gt: input.from } },
        select: { startsAt: true, endsAt: true },
      },
      bookings: {
        where: {
          status: { in: [...ACTIVE_STATUSES] },
          startsAt: { lt: input.to },
          blockedUntil: { gt: input.from },
        },
        select: { startsAt: true, blockedUntil: true },
      },
    },
  });
  if (!stylist) return null;

  // BR-06: a stylist can only be booked for assigned services.
  if (stylist.services.length === 0) {
    return { tz: businessZone(input.tz ?? business.timezone), slots: [] };
  }

  // Weekly rules are wall-clock times in the BUSINESS zone, not the viewer's.
  // The viewer tz only labels the response; the engine returns UTC instants.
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
    bookings: stylist.bookings.map((booking) => ({
      startsAt: booking.startsAt,
      blockedUntil: booking.blockedUntil,
    })),
    timeOff: stylist.timeOff.map((window) => ({
      startsAt: window.startsAt,
      endsAt: window.endsAt,
    })),
    rangeStart: input.from,
    rangeEnd: input.to,
    now: input.now ?? new Date(),
    timezone: business.timezone,
  });

  return {
    tz: businessZone(input.tz ?? business.timezone),
    slots: slots.map((slot) => slot.startsAt.toISOString()),
  };
}
