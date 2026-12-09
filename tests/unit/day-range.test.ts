import { describe, expect, it } from 'vitest';
import {
  addDaysToDay,
  dateInZone,
  dayRangeInZone,
  daySpanInZone,
  formatDayLabel,
  resolveTimeZone,
  startOfWeekDay,
  todayInZone,
  wallTimeToInstant,
} from '../../src/lib/day-range';

describe('dayRangeInZone', () => {
  it('returns UTC bounds for a New York winter day', () => {
    const { from, to } = dayRangeInZone('2026-12-01', 'America/New_York');
    expect(from).toBe('2026-12-01T05:00:00.000Z');
    expect(to).toBe('2026-12-02T05:00:00.000Z');
  });

  it('handles the 23-hour spring-forward day', () => {
    const { from, to } = dayRangeInZone('2026-03-08', 'America/New_York');
    expect(from).toBe('2026-03-08T05:00:00.000Z');
    expect(to).toBe('2026-03-09T04:00:00.000Z');
  });

  it('handles the 25-hour fall-back day', () => {
    const { from, to } = dayRangeInZone('2026-11-01', 'America/New_York');
    expect(from).toBe('2026-11-01T04:00:00.000Z');
    expect(to).toBe('2026-11-02T05:00:00.000Z');
  });

  it("keeps the salon's day for a viewer east of the salon", () => {
    // Regression: building the range from a Tokyo browser's local midnight
    // used to send 2026-11-30T15:00:00Z and return the previous day's slots.
    const { from, to } = dayRangeInZone('2026-12-01', 'America/New_York');
    expect(new Date(from).getUTCDate()).toBe(1);
    expect(new Date(to).getUTCDate()).toBe(2);
  });

  it('works for a non-American zone', () => {
    const { from, to } = dayRangeInZone('2026-12-01', 'Asia/Tokyo');
    expect(from).toBe('2026-11-30T15:00:00.000Z');
    expect(to).toBe('2026-12-01T15:00:00.000Z');
  });

  it('starts a skipped midnight at the first real wall time (Santiago)', () => {
    // 2026-09-06 00:00 does not exist; the day begins at 01:00 -03.
    const { from, to } = dayRangeInZone('2026-09-06', 'America/Santiago');
    expect(from).toBe('2026-09-06T04:00:00.000Z');
    expect(to).toBe('2026-09-07T03:00:00.000Z');
  });

  it('uses the first of two midnights on a fall-back day (Havana)', () => {
    // 2026-11-01 00:00 happens twice; the day starts at the first one and
    // runs 25 hours.
    const { from, to } = dayRangeInZone('2026-11-01', 'America/Havana');
    expect(from).toBe('2026-11-01T04:00:00.000Z');
    expect(to).toBe('2026-11-02T05:00:00.000Z');
    expect(new Date(to).getTime() - new Date(from).getTime()).toBe(
      25 * 3_600_000,
    );
  });

  it('rejects malformed days', () => {
    expect(() => dayRangeInZone('2026-12', 'America/New_York')).toThrow(
      RangeError,
    );
  });
});

describe('dateInZone', () => {
  it("uses the requested zone's calendar day, not the host's", () => {
    const instant = new Date('2026-12-02T02:00:00.000Z');
    expect(dateInZone(instant, 'America/New_York')).toBe('2026-12-01');
    expect(dateInZone(instant, 'Asia/Tokyo')).toBe('2026-12-02');
  });

  it('formats today in the given zone', () => {
    const now = new Date('2026-12-02T02:00:00.000Z');
    expect(todayInZone('America/New_York', now)).toBe('2026-12-01');
  });
});

describe('resolveTimeZone', () => {
  it('keeps valid zones and falls back for invalid ones', () => {
    expect(resolveTimeZone('America/New_York')).toBe('America/New_York');
    expect(resolveTimeZone('Not/AZone')).not.toBe('Not/AZone');
  });
});

describe('calendar day arithmetic', () => {
  it('adds days across month and year boundaries', () => {
    expect(addDaysToDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDay('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysToDay('2026-12-01', 7)).toBe('2026-12-08');
  });

  it('snaps to the Sunday that starts the week', () => {
    // 2026-12-01 is a Tuesday.
    expect(startOfWeekDay('2026-12-01')).toBe('2026-11-29');
    expect(startOfWeekDay('2026-11-29')).toBe('2026-11-29');
  });

  it('builds multi-day spans for the dashboard week', () => {
    const { from, to } = daySpanInZone('2026-11-29', 7, 'America/New_York');
    expect(from).toBe('2026-11-29T05:00:00.000Z');
    expect(to).toBe('2026-12-06T05:00:00.000Z');
  });
});

describe('wallTimeToInstant', () => {
  it('converts business wall time to UTC', () => {
    expect(
      wallTimeToInstant('2026-12-01T09:00', 'America/New_York').toISOString(),
    ).toBe('2026-12-01T14:00:00.000Z');
  });

  it('uses the first occurrence of an ambiguous fall-back time', () => {
    // 2026-11-01 01:30 happens twice in New York (EDT then EST).
    expect(
      wallTimeToInstant('2026-11-01T01:30', 'America/New_York').toISOString(),
    ).toBe('2026-11-01T05:30:00.000Z');
  });

  it('resolves a skipped spring-forward time to the next real instant', () => {
    // 2026-03-08 02:30 does not exist in New York.
    expect(
      wallTimeToInstant('2026-03-08T02:30', 'America/New_York').toISOString(),
    ).toBe('2026-03-08T07:30:00.000Z');
  });

  it('rejects malformed input', () => {
    expect(() => wallTimeToInstant('2026-12-01', 'America/New_York')).toThrow(
      RangeError,
    );
  });
});

describe('formatDayLabel', () => {
  it('formats a calendar day without shifting it', () => {
    expect(formatDayLabel('2026-12-01', { weekday: 'short' })).toBe('Tue');
    expect(
      formatDayLabel('2026-12-01', { month: 'short', day: 'numeric' }),
    ).toBe('Dec 1');
  });
});
