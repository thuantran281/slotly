import { describe, expect, it } from 'vitest';
import {
  bookingPriceCents,
  canChangeStatusNow,
  canModifyBooking,
  canStaffModifyBooking,
  canTransition,
  isActiveStatus,
} from '../../src/lib/booking-rules';

const now = new Date('2026-03-02T12:00:00.000Z');

describe('booking rules', () => {
  it('treats PENDING, CONFIRMED and IN_PROGRESS as active', () => {
    expect(isActiveStatus('PENDING')).toBe(true);
    expect(isActiveStatus('CONFIRMED')).toBe(true);
    expect(isActiveStatus('IN_PROGRESS')).toBe(true);
    expect(isActiveStatus('CANCELLED')).toBe(false);
    expect(isActiveStatus('COMPLETED')).toBe(false);
    expect(isActiveStatus('NO_SHOW')).toBe(false);
  });

  it('allows modification exactly at the 24h cutoff', () => {
    const startsAt = new Date('2026-03-03T12:00:00.000Z');

    expect(canModifyBooking({ status: 'CONFIRMED', startsAt, now })).toBe(true);
  });

  it('rejects modification inside the cutoff and for inactive bookings', () => {
    const justInside = new Date('2026-03-03T11:59:00.000Z');
    const outside = new Date('2026-03-03T13:00:00.000Z');

    expect(
      canModifyBooking({ status: 'CONFIRMED', startsAt: justInside, now }),
    ).toBe(false);
    expect(
      canModifyBooking({ status: 'CANCELLED', startsAt: outside, now }),
    ).toBe(false);
    expect(
      canModifyBooking({ status: 'IN_PROGRESS', startsAt: outside, now }),
    ).toBe(false);
  });

  it('allows only the defined status transitions', () => {
    expect(canTransition('CONFIRMED', 'CANCELLED')).toBe(true);
    expect(canTransition('CONFIRMED', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('CONFIRMED', 'COMPLETED')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'COMPLETED')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'NO_SHOW')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'CANCELLED')).toBe(false);
    expect(canTransition('PENDING', 'CONFIRMED')).toBe(true);
    expect(canTransition('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canTransition('COMPLETED', 'NO_SHOW')).toBe(false);
  });

  it('derives price from the service record', () => {
    expect(bookingPriceCents({ priceCents: 3500 })).toBe(3500);
  });

  it('allows staff overrides only for active bookings before the start', () => {
    const startsAt = new Date('2026-03-03T12:00:00.000Z');
    const insideCutoff = new Date('2026-03-03T11:00:00.000Z');
    const atStart = new Date('2026-03-03T12:00:00.000Z');

    expect(
      canStaffModifyBooking({
        status: 'CONFIRMED',
        startsAt,
        now: insideCutoff,
      }),
    ).toBe(true);
    expect(
      canStaffModifyBooking({ status: 'PENDING', startsAt, now: insideCutoff }),
    ).toBe(true);
    expect(
      canStaffModifyBooking({ status: 'CONFIRMED', startsAt, now: atStart }),
    ).toBe(false);
    expect(
      canStaffModifyBooking({
        status: 'IN_PROGRESS',
        startsAt,
        now: insideCutoff,
      }),
    ).toBe(false);
    expect(
      canStaffModifyBooking({
        status: 'CANCELLED',
        startsAt,
        now: insideCutoff,
      }),
    ).toBe(false);
  });

  it('only allows status actions around the appointment time', () => {
    const startsAt = new Date('2026-03-02T15:00:00.000Z');
    const beforeGrace = new Date('2026-03-02T14:44:00.000Z');
    const insideGrace = new Date('2026-03-02T14:46:00.000Z');
    const atStart = new Date('2026-03-02T15:00:00.000Z');

    expect(
      canChangeStatusNow({ status: 'IN_PROGRESS', startsAt, now: beforeGrace }),
    ).toBe(false);
    expect(
      canChangeStatusNow({ status: 'IN_PROGRESS', startsAt, now: insideGrace }),
    ).toBe(true);
    expect(
      canChangeStatusNow({ status: 'COMPLETED', startsAt, now: insideGrace }),
    ).toBe(true);
    expect(
      canChangeStatusNow({ status: 'NO_SHOW', startsAt, now: insideGrace }),
    ).toBe(false);
    expect(
      canChangeStatusNow({ status: 'NO_SHOW', startsAt, now: atStart }),
    ).toBe(true);
  });
});
