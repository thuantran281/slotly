import { describe, expect, it } from 'vitest';
import {
  businessZone,
  DEFAULT_TIMEZONE,
  isValidTimeZone,
  toLocalISO,
  toRuleWeekday,
} from '../../src/lib/timezone';

describe('timezone helpers', () => {
  it('validates IANA zone names', () => {
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
  });

  it('falls back to the business zone for invalid input', () => {
    expect(businessZone(null)).toBe(DEFAULT_TIMEZONE);
    expect(businessZone('Not/AZone')).toBe(DEFAULT_TIMEZONE);
    expect(businessZone('Europe/London')).toBe('Europe/London');
  });

  it('formats a UTC instant as local wall-clock time', () => {
    expect(
      toLocalISO(new Date('2026-03-02T14:00:00.000Z'), 'America/New_York'),
    ).toBe('2026-03-02T09:00');
  });

  it('maps Luxon weekdays to rule weekdays', () => {
    expect(toRuleWeekday(1)).toBe(1); // Monday
    expect(toRuleWeekday(6)).toBe(6); // Saturday
    expect(toRuleWeekday(7)).toBe(0); // Sunday
  });
});
