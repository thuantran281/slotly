import { DateTime } from 'luxon';
import { businessZone, toLocalISO, toRuleWeekday } from './timezone';

export interface SlotService {
  durationMin: number;
  bufferAfterMin: number;
}

export interface SlotRule {
  /** 0 = Sunday ... 6 = Saturday */
  weekday: number;
  /** Local wall-clock, "HH:mm" */
  startTime: string;
  endTime: string;
}

export interface Interval {
  startsAt: Date;
  endsAt: Date;
}

export interface BookingInterval {
  startsAt: Date;
  /** endsAt + the service's buffer */
  blockedUntil: Date;
}

export interface SlotQuery {
  service: SlotService;
  rules: SlotRule[];
  bookings: BookingInterval[];
  timeOff: Interval[];
  rangeStart: Date;
  rangeEnd: Date;
  now: Date;
  timezone: string;
  leadTimeMin?: number;
  maxAdvanceDays?: number;
  slotIntervalMin?: number;
}

export interface Slot {
  startsAt: Date;
  endsAt: Date;
  blockedUntil: Date;
  localStart: string;
}

/**
 * Merge slot lists from several stylists into one list keyed by start time.
 * Ends and buffers are service-derived, so the first slot for a given start wins.
 */
export function mergeSlots(slotLists: Slot[][]): Slot[] {
  const byStart = new Map<number, Slot>();
  for (const slots of slotLists) {
    for (const slot of slots) {
      const key = slot.startsAt.getTime();
      if (!byStart.has(key)) byStart.set(key, slot);
    }
  }
  return [...byStart.values()].sort(
    (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  );
}

const DEFAULTS = {
  leadTimeMin: 120,
  maxAdvanceDays: 60,
  slotIntervalMin: 15,
};

function parseClock(value: string): { hour: number; minute: number } | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  return { hour, minute };
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && aEnd > bStart;
}

/**
 * Generates bookable slots. Pure: no database, no clock, no network.
 * `now` is injected so tests can control lead time and DST scenarios.
 */
export function getAvailableSlots(query: SlotQuery): Slot[] {
  const zone = businessZone(query.timezone);
  const leadMs = (query.leadTimeMin ?? DEFAULTS.leadTimeMin) * 60_000;
  const advanceMs =
    (query.maxAdvanceDays ?? DEFAULTS.maxAdvanceDays) * 86_400_000;
  const stepMs = (query.slotIntervalMin ?? DEFAULTS.slotIntervalMin) * 60_000;
  const serviceMs = query.service.durationMin * 60_000;
  const blockMs =
    (query.service.durationMin + query.service.bufferAfterMin) * 60_000;

  const nowMs = query.now.getTime();
  const earliestMs = nowMs + leadMs;
  const latestMs = nowMs + advanceMs;
  const rangeStartMs = query.rangeStart.getTime();
  const rangeEndMs = query.rangeEnd.getTime();

  const bookingWindows = query.bookings.map((booking) => ({
    start: booking.startsAt.getTime(),
    end: booking.blockedUntil.getTime(),
  }));
  const timeOffWindows = query.timeOff.map((window) => ({
    start: window.startsAt.getTime(),
    end: window.endsAt.getTime(),
  }));

  const rulesByWeekday = new Map<number, SlotRule[]>();
  for (const rule of query.rules) {
    const existing = rulesByWeekday.get(rule.weekday) ?? [];
    existing.push(rule);
    rulesByWeekday.set(rule.weekday, existing);
  }

  const slots: Slot[] = [];
  const seen = new Set<number>();

  let day = DateTime.fromJSDate(query.rangeStart, { zone }).startOf('day');
  const lastDay = DateTime.fromJSDate(query.rangeEnd, { zone }).startOf('day');

  while (day <= lastDay) {
    const weekday = toRuleWeekday(day.weekday);

    for (const rule of rulesByWeekday.get(weekday) ?? []) {
      const startClock = parseClock(rule.startTime);
      const endClock = parseClock(rule.endTime);
      if (!startClock || !endClock) continue;

      const ruleStart = day.set({
        hour: startClock.hour,
        minute: startClock.minute,
        second: 0,
        millisecond: 0,
      });
      const ruleEnd = day.set({
        hour: endClock.hour,
        minute: endClock.minute,
        second: 0,
        millisecond: 0,
      });

      // A rule that begins at a nonexistent local time (spring-forward) is
      // skipped for that day rather than silently shifted.
      if (!ruleStart.isValid || !ruleEnd.isValid) continue;

      const ruleStartMs = ruleStart.toMillis();
      const ruleEndMs = ruleEnd.toMillis();
      if (ruleEndMs <= ruleStartMs) continue;

      for (
        let candidateMs = ruleStartMs;
        candidateMs < ruleEndMs;
        candidateMs += stepMs
      ) {
        if (seen.has(candidateMs)) continue;

        const blockEndMs = candidateMs + blockMs;
        if (blockEndMs > ruleEndMs) continue;
        if (candidateMs < rangeStartMs || candidateMs >= rangeEndMs) continue;
        if (candidateMs < earliestMs || candidateMs > latestMs) continue;

        if (
          bookingWindows.some((window) =>
            overlaps(candidateMs, blockEndMs, window.start, window.end),
          )
        ) {
          continue;
        }

        if (
          timeOffWindows.some((window) =>
            overlaps(
              candidateMs,
              candidateMs + serviceMs,
              window.start,
              window.end,
            ),
          )
        ) {
          continue;
        }

        seen.add(candidateMs);
        const startsAt = new Date(candidateMs);
        slots.push({
          startsAt,
          endsAt: new Date(candidateMs + serviceMs),
          blockedUntil: new Date(blockEndMs),
          localStart: toLocalISO(startsAt, zone),
        });
      }
    }

    day = day.plus({ days: 1 });
  }

  return slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}
