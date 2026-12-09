import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import {
  getAvailableSlots,
  mergeSlots,
  type SlotQuery,
} from '../../src/lib/slots';

const TZ = 'America/New_York';
const EARLY_NOW = DateTime.fromISO('2026-03-01T00:00', { zone: TZ }).toJSDate();

function dayStart(date: string) {
  return DateTime.fromISO(date, { zone: TZ }).startOf('day').toJSDate();
}

function dayEnd(date: string) {
  return DateTime.fromISO(date, { zone: TZ })
    .startOf('day')
    .plus({ days: 1 })
    .toJSDate();
}

function local(date: string) {
  return DateTime.fromISO(date, { zone: TZ }).toJSDate();
}

function ruleWeekday(date: string) {
  return DateTime.fromISO(date, { zone: TZ }).weekday % 7;
}

function makeQuery(
  date: string,
  overrides: Partial<SlotQuery> = {},
): SlotQuery {
  return {
    service: { durationMin: 30, bufferAfterMin: 10 },
    rules: [
      { weekday: ruleWeekday(date), startTime: '09:00', endTime: '17:00' },
    ],
    bookings: [],
    timeOff: [],
    rangeStart: dayStart(date),
    rangeEnd: dayEnd(date),
    now: EARLY_NOW,
    timezone: TZ,
    ...overrides,
  };
}

describe('getAvailableSlots', () => {
  it('generates 15-minute candidates inside the daily window', () => {
    const slots = getAvailableSlots(makeQuery('2026-03-02'));

    expect(slots).toHaveLength(30);
    expect(slots[0].localStart).toBe('2026-03-02T09:00');
    expect(slots.at(-1)?.localStart).toBe('2026-03-02T16:15');
  });

  it('requires duration + buffer to fit before closing time', () => {
    const withBuffer = getAvailableSlots(makeQuery('2026-03-02'));
    const withoutBuffer = getAvailableSlots(
      makeQuery('2026-03-02', {
        service: { durationMin: 30, bufferAfterMin: 0 },
      }),
    );

    expect(withBuffer.at(-1)?.localStart).toBe('2026-03-02T16:15');
    expect(withoutBuffer.at(-1)?.localStart).toBe('2026-03-02T16:30');
  });

  it('removes slots overlapping an existing booking including its buffer', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-03-02', {
        bookings: [
          {
            startsAt: local('2026-03-02T10:00'),
            blockedUntil: local('2026-03-02T10:40'),
          },
        ],
      }),
    );
    const labels = slots.map((slot) => slot.localStart);

    expect(labels).not.toContain('2026-03-02T09:45');
    expect(labels).not.toContain('2026-03-02T10:00');
    expect(labels).not.toContain('2026-03-02T10:15');
    expect(labels).not.toContain('2026-03-02T10:30');
    expect(labels).toContain('2026-03-02T10:45');
  });

  it('removes slots overlapping a time-off window', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-03-02', {
        timeOff: [
          {
            startsAt: local('2026-03-02T12:00'),
            endsAt: local('2026-03-02T13:00'),
          },
        ],
      }),
    );
    const labels = slots.map((slot) => slot.localStart);

    expect(labels).not.toContain('2026-03-02T11:45');
    expect(labels).not.toContain('2026-03-02T12:00');
    expect(labels).toContain('2026-03-02T13:00');
  });

  it('respects lead time', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-03-02', {
        now: local('2026-03-02T08:30'),
        leadTimeMin: 120,
      }),
    );

    expect(slots[0].localStart).toBe('2026-03-02T10:30');
  });

  it('respects the maximum advance window', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-03-05', { maxAdvanceDays: 1 }),
    );

    expect(slots).toHaveLength(0);
  });

  it('never offers nonexistent local times on DST spring-forward', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-03-08', {
        rules: [{ weekday: 0, startTime: '01:00', endTime: '04:00' }],
        service: { durationMin: 30, bufferAfterMin: 0 },
      }),
    );
    const labels = slots.map((slot) => slot.localStart);

    expect(labels.some((label) => label.includes('T02:'))).toBe(false);
    expect(labels.some((label) => label.includes('T01:'))).toBe(true);
    expect(labels.some((label) => label.includes('T03:'))).toBe(true);
  });

  it('keeps both repeated local hours on DST fall-back as distinct instants', () => {
    const slots = getAvailableSlots(
      makeQuery('2026-11-01', {
        now: DateTime.fromISO('2026-10-15T00:00', { zone: TZ }).toJSDate(),
        rules: [{ weekday: 0, startTime: '01:00', endTime: '04:00' }],
        service: { durationMin: 30, bufferAfterMin: 0 },
      }),
    );
    const oneOClock = slots.filter(
      (slot) => slot.localStart === '2026-11-01T01:00',
    );
    const instants = new Set(oneOClock.map((slot) => slot.startsAt.getTime()));

    expect(oneOClock).toHaveLength(2);
    expect(instants.size).toBe(2);
  });

  it('returns slots sorted by instant', () => {
    const slots = getAvailableSlots(makeQuery('2026-03-02'));
    const times = slots.map((slot) => slot.startsAt.getTime());

    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });
});

describe('mergeSlots', () => {
  function slotAt(iso: string) {
    const startsAt = new Date(iso);
    return {
      startsAt,
      endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      blockedUntil: new Date(startsAt.getTime() + 40 * 60_000),
      localStart: iso,
    };
  }

  it('dedupes shared start times and keeps one entry per instant', () => {
    const merged = mergeSlots([
      [slotAt('2026-03-02T14:00:00.000Z'), slotAt('2026-03-02T15:00:00.000Z')],
      [slotAt('2026-03-02T15:00:00.000Z'), slotAt('2026-03-02T16:00:00.000Z')],
    ]);

    expect(merged.map((slot) => slot.startsAt.toISOString())).toEqual([
      '2026-03-02T14:00:00.000Z',
      '2026-03-02T15:00:00.000Z',
      '2026-03-02T16:00:00.000Z',
    ]);
  });

  it('returns an empty list when no stylist has a slot', () => {
    expect(mergeSlots([[], []])).toEqual([]);
  });
});
