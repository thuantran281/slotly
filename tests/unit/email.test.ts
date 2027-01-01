import { describe, expect, it } from 'vitest';
import {
  buildBookingCancellation,
  buildBookingReschedule,
  buildStaffCancellation,
  buildStaffNotification,
  buildStaffReschedule,
  type BookingCancellationInput,
  type BookingRescheduleInput,
  type StaffBookingCancellationInput,
  type StaffBookingNotificationInput,
  type StaffBookingRescheduleInput,
} from '@/server/email';

const base: StaffBookingNotificationInput = {
  bookingId: 'booking-1',
  to: ['owner@example.com'],
  customerName: 'Demo Customer',
  customerEmail: 'demo@example.com',
  customerPhone: '555-0100',
  notes: 'Please use fragrance-free products.',
  businessName: 'Fade & Co.',
  serviceName: 'Haircut',
  stylistName: 'Maya',
  startsAt: new Date('2026-12-04T15:00:00.000Z'),
  timezone: 'America/New_York',
  dashboardPath: '/dashboard',
};

describe('buildStaffNotification', () => {
  it('strips control characters from subject components', () => {
    const { subject } = buildStaffNotification(
      {
        ...base,
        customerName: 'Demo\r\nBcc: evil@example.com',
        serviceName: 'Haircut\t\x00',
      },
      'https://slotly.test/dashboard',
    );

    expect(subject).toBe('New booking: Demo Bcc: evil@example.com - Haircut');
    expect(subject).not.toMatch(/[\r\n\t\x00]/);
  });

  it('includes the booking, customer, notes, and dashboard link', () => {
    const { subject, text } = buildStaffNotification(
      base,
      'https://slotly.test/dashboard',
    );

    expect(subject).toBe('New booking: Demo Customer - Haircut');
    expect(text).toContain('Service: Haircut');
    expect(text).toContain('Stylist: Maya');
    expect(text).toContain('10:00 AM'); // 15:00 UTC in America/New_York
    expect(text).toContain('Customer: Demo Customer');
    expect(text).toContain('Email: demo@example.com');
    expect(text).toContain('Phone: 555-0100');
    expect(text).toContain('Notes: Please use fragrance-free products.');
    expect(text).toContain('https://slotly.test/dashboard');
  });

  it('omits optional fields when they are empty', () => {
    const { text } = buildStaffNotification(
      { ...base, customerPhone: null, notes: null },
      'https://slotly.test/dashboard',
    );

    expect(text).not.toContain('Phone:');
    expect(text).not.toContain('Notes:');
  });
});

const changeBase = {
  bookingId: 'booking-1',
  to: 'demo@example.com',
  customerName: 'Demo Customer',
  businessName: 'Fade & Co.',
  serviceName: 'Haircut',
  stylistName: 'Maya',
  startsAt: new Date('2026-12-04T17:00:00.000Z'),
  timezone: 'America/New_York',
};

const cancellation: BookingCancellationInput = {
  ...changeBase,
  rebookPath: '/book/fade-and-co',
};

const reschedule: BookingRescheduleInput = {
  ...changeBase,
  managePath: '/b/token-1',
  previousStartsAt: new Date('2026-12-04T15:00:00.000Z'),
};

describe('buildBookingCancellation', () => {
  it('confirms the cancellation and links back to the booking page', () => {
    const { subject, text } = buildBookingCancellation(
      cancellation,
      'https://slotly.test/book/fade-and-co',
    );

    expect(subject).toBe('Your booking at Fade & Co. was cancelled');
    expect(text).toContain('has been cancelled.');
    expect(text).toContain('Was: Friday, December 4, 2026 at 12:00 PM');
    expect(text).toContain('https://slotly.test/book/fade-and-co');
    expect(text).not.toContain('Manage or cancel');
  });
});

describe('buildBookingReschedule', () => {
  it('shows the old and new times and keeps the manage link', () => {
    const { subject, text } = buildBookingReschedule(
      reschedule,
      'https://slotly.test/b/token-1',
    );

    expect(subject).toBe('Your booking at Fade & Co. has moved');
    expect(text).toContain('has been moved.');
    expect(text).toContain('Was: Friday, December 4, 2026 at 10:00 AM');
    expect(text).toContain('Now: Friday, December 4, 2026 at 12:00 PM');
    expect(text).toContain('https://slotly.test/b/token-1');
  });
});

const staffCancellation: StaffBookingCancellationInput = base;

const staffReschedule: StaffBookingRescheduleInput = {
  ...base,
  startsAt: new Date('2026-12-04T17:00:00.000Z'),
  previousStartsAt: new Date('2026-12-04T15:00:00.000Z'),
};

describe('buildStaffCancellation', () => {
  it('names the customer and shows the cancelled time and contact details', () => {
    const { subject, text } = buildStaffCancellation(
      staffCancellation,
      'https://slotly.test/dashboard',
    );

    expect(subject).toBe('Booking cancelled: Demo Customer - Haircut');
    expect(text).toContain('was cancelled.');
    expect(text).toContain('Was: Friday, December 4, 2026 at 10:00 AM');
    expect(text).toContain('Email: demo@example.com');
    expect(text).toContain('Notes: Please use fragrance-free products.');
    expect(text).toContain('https://slotly.test/dashboard');
    expect(text).not.toContain('/b/');
  });
});

describe('buildStaffReschedule', () => {
  it('shows the old and new times to the staff', () => {
    const { subject, text } = buildStaffReschedule(
      staffReschedule,
      'https://slotly.test/dashboard',
    );

    expect(subject).toBe('Booking moved: Demo Customer - Haircut');
    expect(text).toContain('was rescheduled.');
    expect(text).toContain('Was: Friday, December 4, 2026 at 10:00 AM');
    expect(text).toContain('Now: Friday, December 4, 2026 at 12:00 PM');
    expect(text).toContain('https://slotly.test/dashboard');
    expect(text).not.toContain('/b/');
  });
});
