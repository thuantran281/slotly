import { randomUUID } from 'node:crypto';
import { type Booking, type BookingStatus } from '@prisma/client';
import { withTenant } from '@/lib/db';
import { getAvailableSlots } from '@/lib/slots';
import { businessZone } from '@/lib/timezone';
import type { CreateBookingInput } from '@/lib/schemas';
import {
  composeBookingConfirmation,
  composeStaffBookingNotification,
} from '@/server/email';
import { enqueueEmails } from '@/server/email-outbox';
import { staffRecipientEmails } from '@/server/staff-recipients';
import { isNoOverlapError } from '@/server/prisma-errors';
import { ACTIVE_STATUSES, ANY_STYLIST_ID } from '@/lib/booking-rules';
import { findTenantBySlug } from '@/server/tenant';
import { DateTime } from 'luxon';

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
  stylist: { id: string; name: string };
}

type BookingCandidate = {
  stylist: {
    id: string;
    name: string;
    user: { email: string } | null;
  };
  slot: { startsAt: Date; endsAt: Date; blockedUntil: Date };
  load: number;
};

function sameInstant(a: Date, b: Date): boolean {
  return a.getTime() === b.getTime();
}

export async function createPublicBooking(
  slug: string,
  input: CreateBookingInput,
  now = new Date(),
): Promise<CreateBookingResult> {
  const tenant = await findTenantBySlug(slug);
  if (!tenant) throw new BookingError(404, 'Business not found');

  const business = await withTenant(tenant.id, (tx) =>
    tx.business.findUnique({
      where: { id: tenant.id },
      select: {
        id: true,
        name: true,
        timezone: true,
        users: {
          where: { role: 'OWNER' },
          select: { email: true },
        },
      },
    }),
  );
  if (!business) throw new BookingError(404, 'Business not found');

  const startsAt = input.startsAt;
  if (Number.isNaN(startsAt.getTime())) {
    throw new BookingError(400, 'Invalid startsAt');
  }

  const { service, candidates } = await withTenant(tenant.id, async (tx) => {
    const service = await tx.service.findFirst({
      where: { id: input.serviceId, businessId: tenant.id, isActive: true },
      select: {
        id: true,
        name: true,
        durationMin: true,
        bufferAfterMin: true,
        priceCents: true,
      },
    });
    if (!service) throw new BookingError(404, 'Service or stylist not found');

    const zone = businessZone(business.timezone);
    const dayStart = DateTime.fromJSDate(startsAt, { zone }).startOf('day');
    if (!dayStart.isValid) throw new BookingError(400, 'Invalid startsAt');
    const rangeStart = dayStart.toJSDate();
    const rangeEnd = dayStart.plus({ days: 1 }).toJSDate();

    const stylistSelect = {
      id: true,
      name: true,
      services: {
        where: { serviceId: input.serviceId },
        select: { serviceId: true },
      },
      availability: {
        select: { weekday: true, startTime: true, endTime: true },
      },
      user: { select: { email: true } },
    } as const;

    // "Any stylist" considers everyone who offers the service; a specific id is
    // loaded even without it so the caller gets the clearer 409 below.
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
      throw new BookingError(404, 'Service or stylist not found');
    }
    if (
      input.stylistId !== ANY_STYLIST_ID &&
      stylists[0].services.length === 0
    ) {
      throw new BookingError(409, 'Stylist does not offer this service');
    }

    const eligible = stylists.filter((stylist) => stylist.services.length > 0);
    if (eligible.length === 0) {
      throw new BookingError(409, 'No stylist offers this service');
    }

    const stylistIds = eligible.map((stylist) => stylist.id);
    const timeOffRows = await tx.timeOff.findMany({
      where: {
        stylistId: { in: stylistIds },
        stylist: { businessId: tenant.id },
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
      },
      select: { stylistId: true, startsAt: true, endsAt: true },
    });
    const bookingRows = await tx.booking.findMany({
      where: {
        businessId: tenant.id,
        stylistId: { in: stylistIds },
        status: { in: [...ACTIVE_STATUSES] },
        startsAt: { lt: rangeEnd },
        blockedUntil: { gt: rangeStart },
      },
      select: { stylistId: true, startsAt: true, blockedUntil: true },
    });

    const timeOffByStylist = new Map<
      string,
      { startsAt: Date; endsAt: Date }[]
    >();
    for (const row of timeOffRows) {
      const list = timeOffByStylist.get(row.stylistId) ?? [];
      list.push({ startsAt: row.startsAt, endsAt: row.endsAt });
      timeOffByStylist.set(row.stylistId, list);
    }

    const bookingsByStylist = new Map<
      string,
      { startsAt: Date; blockedUntil: Date }[]
    >();
    for (const row of bookingRows) {
      const list = bookingsByStylist.get(row.stylistId) ?? [];
      list.push({ startsAt: row.startsAt, blockedUntil: row.blockedUntil });
      bookingsByStylist.set(row.stylistId, list);
    }

    // Run the pure engine per stylist to find everyone who can take this instant.
    const candidates: BookingCandidate[] = [];
    for (const stylist of eligible) {
      const dayBookings = bookingsByStylist.get(stylist.id) ?? [];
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
        bookings: dayBookings,
        timeOff: timeOffByStylist.get(stylist.id) ?? [],
        rangeStart,
        rangeEnd,
        now,
        timezone: business.timezone,
      });
      const matchingSlot = slots.find((slot) =>
        sameInstant(slot.startsAt, startsAt),
      );
      if (matchingSlot) {
        candidates.push({
          stylist,
          slot: matchingSlot,
          load: dayBookings.length,
        });
      }
    }

    if (candidates.length === 0) {
      throw new BookingError(409, 'Slot no longer available');
    }

    // "Any stylist" goes to the least-booked person that day; the id tie-break
    // keeps repeated demo runs deterministic.
    candidates.sort(
      (a, b) => a.load - b.load || a.stylist.id.localeCompare(b.stylist.id),
    );

    return { service, candidates };
  });

  const normalizedEmail = input.customer.email.trim().toLowerCase();

  let booking: Booking | null = null;
  let chosen: BookingCandidate | null = null;

  for (const candidate of candidates) {
    try {
      booking = await withTenant(tenant.id, async (tx) => {
        const customer = await tx.customer.upsert({
          where: {
            businessId_email: {
              businessId: tenant.id,
              email: normalizedEmail,
            },
          },
          update: {
            name: input.customer.name,
            phone: input.customer.phone ?? null,
          },
          create: {
            businessId: tenant.id,
            email: normalizedEmail,
            name: input.customer.name,
            phone: input.customer.phone ?? null,
          },
          select: { id: true },
        });

        const created = await tx.booking.create({
          data: {
            businessId: tenant.id,
            stylistId: candidate.stylist.id,
            serviceId: service.id,
            customerId: customer.id,
            startsAt: candidate.slot.startsAt,
            endsAt: candidate.slot.endsAt,
            blockedUntil: candidate.slot.blockedUntil,
            status: 'CONFIRMED',
            cancelToken: randomUUID(),
            notes: input.notes,
          },
        });

        // The owner and the assigned stylist both get a heads-up. Dedupe so an
        // owner who also styles does not receive the same message twice.
        const staffRecipients = staffRecipientEmails([
          ...business.users.map((user) => user.email),
          candidate.stylist.user?.email,
        ]);

        // The booking and its notifications commit together. Delivery happens
        // after the transaction; a failed send is retried from the outbox.
        await enqueueEmails(tx, tenant.id, [
          composeBookingConfirmation({
            bookingId: created.id,
            to: normalizedEmail,
            customerName: input.customer.name,
            businessName: business.name,
            serviceName: service.name,
            stylistName: candidate.stylist.name,
            startsAt: created.startsAt,
            timezone: business.timezone,
            managePath: `/b/${created.cancelToken}`,
          }),
          composeStaffBookingNotification({
            bookingId: created.id,
            to: staffRecipients,
            customerName: input.customer.name,
            customerEmail: normalizedEmail,
            customerPhone: input.customer.phone ?? null,
            notes: input.notes ?? null,
            businessName: business.name,
            serviceName: service.name,
            stylistName: candidate.stylist.name,
            startsAt: created.startsAt,
            timezone: business.timezone,
            dashboardPath: '/dashboard',
          }),
        ]);

        return created;
      });
      chosen = candidate;
      break;
    } catch (error) {
      // With "any stylist" a concurrent request can take this person's slot;
      // fall through to the next free candidate instead of failing the booking.
      if (isNoOverlapError(error)) continue;
      throw error;
    }
  }

  if (!booking || !chosen) {
    throw new BookingError(409, 'Slot no longer available');
  }

  const managePath = `/b/${booking.cancelToken}`;

  // Delivery is kicked after the response is sent by the route handler. If
  // that kick is lost or Resend is down, the row stays queued for the scheduled
  // retry/cron safety net; the booking itself is already committed.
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
    stylist: { id: chosen.stylist.id, name: chosen.stylist.name },
  };
}
