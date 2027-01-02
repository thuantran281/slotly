import { withTenant } from '@/lib/db';
import { ACTIVE_STATUSES } from '@/lib/booking-rules';
import { MAX_AVAILABILITY_RANGE_MS } from '@/lib/availability-window';
import { getAvailableSlots, type Slot } from '@/lib/slots';
import { businessZone } from '@/lib/timezone';
import { DateTime } from 'luxon';

export type RescheduleSlot = {
  startsAt: Date;
  endsAt: Date;
  blockedUntil: Date;
};

export type RescheduleSlotResult =
  | { ok: true; slot: RescheduleSlot }
  | { ok: false; status: 400 | 409; message: string };

export type RescheduleSlotsResult =
  | { ok: true; slots: Slot[] }
  | { ok: false; status: 400 | 409; message: string };

type RescheduleSlotBase = {
  bookingId: string;
  businessId: string;
  stylistId: string;
  service: { durationMin: number; bufferAfterMin: number };
  timezone: string;
  now: Date;
};

function sameInstant(a: Date, b: Date) {
  return a.getTime() === b.getTime();
}

async function slotsForRange(
  input: RescheduleSlotBase & { rangeStart: Date; rangeEnd: Date },
): Promise<RescheduleSlotsResult> {
  if (
    Number.isNaN(input.rangeStart.getTime()) ||
    Number.isNaN(input.rangeEnd.getTime()) ||
    input.rangeEnd.getTime() <= input.rangeStart.getTime()
  ) {
    return { ok: false, status: 400, message: 'Invalid date range' };
  }
  if (
    input.rangeEnd.getTime() - input.rangeStart.getTime() >
    MAX_AVAILABILITY_RANGE_MS
  ) {
    return { ok: false, status: 400, message: 'Date range is too large' };
  }

  return withTenant(input.businessId, async (tx) => {
    const stylist = await tx.stylist.findFirst({
      where: { id: input.stylistId, businessId: input.businessId },
      select: {
        id: true,
        isActive: true,
        availability: {
          select: { weekday: true, startTime: true, endTime: true },
        },
      },
    });
    if (!stylist || !stylist.isActive) {
      return { ok: false, status: 409, message: 'Stylist unavailable' };
    }

    const bookings = await tx.booking.findMany({
      where: {
        businessId: input.businessId,
        stylistId: stylist.id,
        status: { in: [...ACTIVE_STATUSES] },
        id: { not: input.bookingId },
        startsAt: { lt: input.rangeEnd },
        blockedUntil: { gt: input.rangeStart },
      },
      select: { startsAt: true, blockedUntil: true },
    });
    const timeOff = await tx.timeOff.findMany({
      where: {
        stylistId: stylist.id,
        stylist: { businessId: input.businessId },
        startsAt: { lt: input.rangeEnd },
        endsAt: { gt: input.rangeStart },
      },
      select: { startsAt: true, endsAt: true },
    });

    const slots = getAvailableSlots({
      service: {
        durationMin: input.service.durationMin,
        bufferAfterMin: input.service.bufferAfterMin,
      },
      rules: stylist.availability,
      bookings,
      timeOff,
      rangeStart: input.rangeStart,
      rangeEnd: input.rangeEnd,
      now: input.now,
      timezone: input.timezone,
    });

    return { ok: true as const, slots };
  });
}

/**
 * Lists every slot a booking could move to in a range. Excludes the booking
 * being moved so its current reservation does not hide valid target times.
 * Used by the staff reschedule dialog and finds the same candidates as
 * `findRescheduleSlot` below.
 */
export async function listRescheduleSlots(
  input: RescheduleSlotBase & { from: Date; to: Date },
): Promise<RescheduleSlotsResult> {
  return slotsForRange({
    ...input,
    rangeStart: input.from,
    rangeEnd: input.to,
  });
}

/**
 * Re-checks a proposed time through the same slot engine customers use:
 * stylist active, 2h lead time, availability rules, time off, and existing
 * active bookings (excluding this booking). Shared by the public manage flow
 * and staff overrides so both enforce the same conflict rules.
 */
export async function findRescheduleSlot(
  input: RescheduleSlotBase & { newStartsAt: Date },
): Promise<RescheduleSlotResult> {
  if (Number.isNaN(input.newStartsAt.getTime())) {
    return { ok: false, status: 400, message: 'Invalid startsAt' };
  }

  const zone = businessZone(input.timezone);
  const dayStart = DateTime.fromJSDate(input.newStartsAt, {
    zone,
  }).startOf('day');
  if (!dayStart.isValid) {
    return { ok: false, status: 400, message: 'Invalid startsAt' };
  }

  const result = await slotsForRange({
    ...input,
    rangeStart: dayStart.toJSDate(),
    rangeEnd: dayStart.plus({ days: 1 }).toJSDate(),
  });
  if (!result.ok) return result;

  const slot = result.slots.find((s) =>
    sameInstant(s.startsAt, input.newStartsAt),
  );
  if (!slot) {
    return { ok: false, status: 409, message: 'Slot no longer available' };
  }

  return { ok: true, slot };
}
