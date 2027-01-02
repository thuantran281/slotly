import { withTenant } from '@/lib/db';
import { getAvailableSlots, mergeSlots } from '@/lib/slots';
import { businessZone } from '@/lib/timezone';
import { ACTIVE_STATUSES, ANY_STYLIST_ID } from '@/lib/booking-rules';
import { findTenantBySlug } from '@/server/tenant';

export interface AvailabilityInput {
  slug: string;
  /** A stylist id, or `ANY_STYLIST_ID` to aggregate every eligible stylist. */
  stylistId: string;
  serviceId: string;
  from: Date;
  to: Date;
  tz?: string;
  /** Injected for deterministic server tests. */
  now?: Date;
}

/**
 * Loads the DB state for one stylist (or all eligible stylists) + service, then
 * delegates to the pure slot engine. Returns null when the business/service or
 * a requested stylist doesn't exist.
 */
export async function getAvailability(input: AvailabilityInput) {
  const tenant = await findTenantBySlug(input.slug);
  if (!tenant) return null;

  return withTenant(tenant.id, async (tx) => {
    const service = await tx.service.findFirst({
      where: { id: input.serviceId, businessId: tenant.id, isActive: true },
      select: { durationMin: true, bufferAfterMin: true },
    });
    if (!service) return null;

    const stylistSelect = {
      id: true,
      services: {
        where: { serviceId: input.serviceId },
        select: { serviceId: true },
      },
      availability: {
        select: { weekday: true, startTime: true, endTime: true },
      },
      timeOff: {
        where: {
          stylist: { businessId: tenant.id },
          startsAt: { lt: input.to },
          endsAt: { gt: input.from },
        },
        select: { startsAt: true, endsAt: true },
      },
      bookings: {
        where: {
          businessId: tenant.id,
          status: { in: [...ACTIVE_STATUSES] },
          startsAt: { lt: input.to },
          blockedUntil: { gt: input.from },
        },
        select: { startsAt: true, blockedUntil: true },
      },
    };

    // "Any stylist" only needs people who actually offer the service; a specific
    // stylist is loaded even without it so the caller distinguishes empty vs 404.
    const stylists =
      input.stylistId === ANY_STYLIST_ID
        ? await tx.stylist.findMany({
            where: {
              businessId: tenant.id,
              isActive: true,
              services: { some: { serviceId: input.serviceId } },
            },
            select: stylistSelect,
          })
        : await tx.stylist.findMany({
            where: {
              id: input.stylistId,
              businessId: tenant.id,
              isActive: true,
            },
            select: stylistSelect,
          });

    if (stylists.length === 0) {
      if (input.stylistId === ANY_STYLIST_ID) {
        return {
          tz: businessZone(input.tz ?? tenant.timezone),
          slots: [] as string[],
        };
      }
      return null;
    }

    const tz = businessZone(input.tz ?? tenant.timezone);
    const eligible = stylists.filter((stylist) => stylist.services.length > 0);

    // BR-06: a stylist can only be booked for assigned services.
    if (eligible.length === 0) {
      return { tz, slots: [] as string[] };
    }

    // Weekly rules are wall-clock times in the BUSINESS zone, not the viewer's.
    // The viewer tz only labels the response; the engine returns UTC instants.
    const slotLists = eligible.map((stylist) =>
      getAvailableSlots({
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
        timezone: tenant.timezone,
      }),
    );

    // One stylist keeps the original list; several are merged by start time so a
    // time that any eligible stylist can take appears exactly once.
    const slots = eligible.length === 1 ? slotLists[0] : mergeSlots(slotLists);

    return {
      tz,
      slots: slots.map((slot) => slot.startsAt.toISOString()),
    };
  });
}
