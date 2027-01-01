import { describe, expect, it } from 'vitest';
import {
  MAX_EMAIL_ATTEMPTS,
  outboxRows,
  retryDelayMs,
} from '@/server/email-outbox';
import type { ComposedEmail } from '@/server/email';

const email: ComposedEmail = {
  kind: 'booking confirmation',
  bookingId: 'booking-1',
  to: ['customer@example.com'],
  subject: 'Your booking',
  text: 'Confirmed',
};

describe('retryDelayMs', () => {
  it('widens the gap after each failure', () => {
    expect(retryDelayMs(1)).toBe(60_000);
    expect(retryDelayMs(2)).toBe(5 * 60_000);
    expect(retryDelayMs(3)).toBe(15 * 60_000);
    expect(retryDelayMs(4)).toBe(60 * 60_000);
  });

  it('caps at the final delay and never returns a negative gap', () => {
    expect(retryDelayMs(5)).toBe(6 * 60 * 60_000);
    expect(retryDelayMs(MAX_EMAIL_ATTEMPTS)).toBe(6 * 60 * 60_000);
    expect(retryDelayMs(0)).toBe(60_000);
  });
});

describe('outboxRows', () => {
  it('keeps rendered emails and drops ones with no recipients', () => {
    const rows = outboxRows('business-1', [
      email,
      { ...email, kind: 'staff notification', to: [] },
    ]);

    expect(rows).toEqual([
      {
        businessId: 'business-1',
        kind: 'booking confirmation',
        bookingId: 'booking-1',
        to: ['customer@example.com'],
        subject: 'Your booking',
        text: 'Confirmed',
      },
    ]);
  });
});
