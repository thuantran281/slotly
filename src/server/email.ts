import { DateTime } from 'luxon';
import { Resend } from 'resend';

import { absoluteUrl } from '@/lib/site-url';
import { businessZone } from '@/lib/timezone';
import { reportError } from '@/server/report-error';

type BookingEmailBase = {
  businessName: string;
  serviceName: string;
  stylistName: string;
  startsAt: Date;
  timezone: string;
};

export type BookingConfirmationInput = BookingEmailBase & {
  bookingId: string;
  to: string;
  customerName: string;
  managePath: string;
};

export type BookingCancellationInput = BookingEmailBase & {
  bookingId: string;
  to: string;
  customerName: string;
  rebookPath: string;
};

export type BookingRescheduleInput = BookingEmailBase & {
  bookingId: string;
  to: string;
  customerName: string;
  managePath: string;
  previousStartsAt: Date;
};

export type StaffBookingNotificationInput = BookingEmailBase & {
  bookingId: string;
  to: string[];
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  notes: string | null;
  dashboardPath: string;
};

type StaffBookingChangeBase = StaffBookingNotificationInput;

export type StaffBookingCancellationInput = StaffBookingChangeBase;

export type StaffBookingRescheduleInput = StaffBookingChangeBase & {
  previousStartsAt: Date;
};

/**
 * A message that is fully rendered and ready to deliver. The outbox stores this
 * shape, so delivery never depends on the booking still existing.
 */
export type ComposedEmail = {
  kind: string;
  bookingId: string | null;
  to: string[];
  subject: string;
  text: string;
  dev?: Record<string, unknown>;
};

function formatStartsAt(startsAt: Date, timezone: string): string {
  return DateTime.fromJSDate(startsAt)
    .setZone(businessZone(timezone))
    .toFormat("cccc, LLLL d, yyyy 'at' h:mm a ZZZZ");
}

function senderAddress(value: string): string {
  const bracketed = value.match(/<([^>]+)>/);
  return (bracketed?.[1] ?? value).trim();
}

/**
 * Email subjects must stay on one line. User-controlled names (customer,
 * service, business) are stripped of CR/LF and other control characters so a
 * booking note or display name cannot inject extra header-like lines.
 */
export function sanitizeSubjectPart(value: string): string {
  return value
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function emailConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY;
  const configuredFrom = process.env.BOOKING_FROM_EMAIL;
  if (!apiKey || !configuredFrom) return null;
  return { apiKey, from: senderAddress(configuredFrom) };
}

function reportMissingConfig(detail: string): void {
  if (process.env.NODE_ENV !== 'production') return;
  void reportError({
    source: 'email:config',
    message:
      'booking email skipped: missing RESEND_API_KEY or BOOKING_FROM_EMAIL',
    detail,
  });
}

/**
 * Sends one composed message through Resend, or logs it in development when
 * email is not configured. Throws when Resend rejects the message so the
 * outbox can retry it; the booking action itself never depends on this.
 */
export async function deliverComposedEmail(
  email: ComposedEmail,
): Promise<void> {
  if (email.to.length === 0) return;

  const config = emailConfig();

  if (!config) {
    const detail = email.bookingId
      ? `booking ${email.bookingId}`
      : 'no booking';
    reportMissingConfig(detail);
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Email is not configured (${email.kind})`);
    }
    console.log(`[email] dev ${email.kind}`, {
      bookingId: email.bookingId,
      to: email.to,
      ...email.dev,
    });
    return;
  }

  const resend = new Resend(config.apiKey);
  const { error } = await resend.emails.send({
    from: `Slotly <${config.from}>`,
    to: email.to,
    subject: email.subject,
    text: email.text,
  });

  if (error) {
    throw new Error(`Resend rejected ${email.kind}: ${error.message}`);
  }
}

export function composeBookingConfirmation(
  input: BookingConfirmationInput,
): ComposedEmail {
  const manageUrl = absoluteUrl(input.managePath);

  return {
    kind: 'booking confirmation',
    bookingId: input.bookingId,
    to: [input.to],
    subject: `Your booking at ${sanitizeSubjectPart(input.businessName)}`,
    text: [
      `Hi ${input.customerName},`,
      '',
      `Your booking at ${input.businessName} is confirmed.`,
      '',
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `When: ${formatStartsAt(input.startsAt, input.timezone)}`,
      '',
      'Manage or cancel your booking here:',
      manageUrl,
      '',
      'Treat this link like a password. Anyone with it can manage this booking.',
    ].join('\n'),
    dev: { manageUrl },
  };
}

export function buildBookingCancellation(
  input: BookingCancellationInput,
  rebookUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Your booking at ${sanitizeSubjectPart(input.businessName)} was cancelled`,
    text: [
      `Hi ${input.customerName},`,
      '',
      `Your booking at ${input.businessName} has been cancelled.`,
      '',
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.startsAt, input.timezone)}`,
      '',
      'Want to book again?',
      rebookUrl,
    ].join('\n'),
  };
}

export function composeBookingCancellation(
  input: BookingCancellationInput,
): ComposedEmail {
  const rebookUrl = absoluteUrl(input.rebookPath);
  const { subject, text } = buildBookingCancellation(input, rebookUrl);

  return {
    kind: 'booking cancellation',
    bookingId: input.bookingId,
    to: [input.to],
    subject,
    text,
    dev: { rebookUrl },
  };
}

export function buildBookingReschedule(
  input: BookingRescheduleInput,
  manageUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Your booking at ${sanitizeSubjectPart(input.businessName)} has moved`,
    text: [
      `Hi ${input.customerName},`,
      '',
      `Your booking at ${input.businessName} has been moved.`,
      '',
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.previousStartsAt, input.timezone)}`,
      `Now: ${formatStartsAt(input.startsAt, input.timezone)}`,
      '',
      'Manage or cancel your booking here:',
      manageUrl,
      '',
      'Treat this link like a password. Anyone with it can manage this booking.',
    ].join('\n'),
  };
}

export function composeBookingReschedule(
  input: BookingRescheduleInput,
): ComposedEmail {
  const manageUrl = absoluteUrl(input.managePath);
  const { subject, text } = buildBookingReschedule(input, manageUrl);

  return {
    kind: 'booking reschedule',
    bookingId: input.bookingId,
    to: [input.to],
    subject,
    text,
    dev: {
      manageUrl,
      previousStartsAt: input.previousStartsAt.toISOString(),
    },
  };
}

type CustomerContact = {
  customerName: string;
  customerEmail: string;
  customerPhone: string | null;
  notes: string | null;
};

function customerLines(input: CustomerContact): string[] {
  const lines = [
    `Customer: ${input.customerName}`,
    `Email: ${input.customerEmail}`,
  ];

  if (input.customerPhone) lines.push(`Phone: ${input.customerPhone}`);
  if (input.notes) lines.push('', `Notes: ${input.notes}`);

  return lines;
}

/**
 * Builds the staff notification. Exported so the content can be tested without
 * sending mail; it never contains the customer's manage token.
 */
export function buildStaffNotification(
  input: StaffBookingNotificationInput,
  dashboardUrl: string,
): { subject: string; text: string } {
  const lines = [
    `New booking at ${input.businessName}.`,
    '',
    `Service: ${input.serviceName}`,
    `Stylist: ${input.stylistName}`,
    `When: ${formatStartsAt(input.startsAt, input.timezone)}`,
    '',
    ...customerLines(input),
    '',
    'Open the dashboard:',
    dashboardUrl,
  ];

  return {
    subject: `New booking: ${sanitizeSubjectPart(input.customerName)} - ${sanitizeSubjectPart(input.serviceName)}`,
    text: lines.join('\n'),
  };
}

export function composeStaffBookingNotification(
  input: StaffBookingNotificationInput,
): ComposedEmail {
  const dashboardUrl = absoluteUrl(input.dashboardPath);
  const { subject, text } = buildStaffNotification(input, dashboardUrl);

  return {
    kind: 'staff notification',
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { dashboardUrl },
  };
}

export function buildStaffCancellation(
  input: StaffBookingCancellationInput,
  dashboardUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Booking cancelled: ${sanitizeSubjectPart(input.customerName)} - ${sanitizeSubjectPart(input.serviceName)}`,
    text: [
      `A booking at ${input.businessName} was cancelled.`,
      '',
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.startsAt, input.timezone)}`,
      '',
      ...customerLines(input),
      '',
      'Open the dashboard:',
      dashboardUrl,
    ].join('\n'),
  };
}

export function buildStaffReschedule(
  input: StaffBookingRescheduleInput,
  dashboardUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Booking moved: ${sanitizeSubjectPart(input.customerName)} - ${sanitizeSubjectPart(input.serviceName)}`,
    text: [
      `A booking at ${input.businessName} was rescheduled.`,
      '',
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.previousStartsAt, input.timezone)}`,
      `Now: ${formatStartsAt(input.startsAt, input.timezone)}`,
      '',
      ...customerLines(input),
      '',
      'Open the dashboard:',
      dashboardUrl,
    ].join('\n'),
  };
}

export function composeStaffBookingCancellation(
  input: StaffBookingCancellationInput,
): ComposedEmail {
  const dashboardUrl = absoluteUrl(input.dashboardPath);
  const { subject, text } = buildStaffCancellation(input, dashboardUrl);

  return {
    kind: 'staff cancellation',
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { dashboardUrl },
  };
}

export function composeStaffBookingReschedule(
  input: StaffBookingRescheduleInput,
): ComposedEmail {
  const dashboardUrl = absoluteUrl(input.dashboardPath);
  const { subject, text } = buildStaffReschedule(input, dashboardUrl);

  return {
    kind: 'staff reschedule',
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { dashboardUrl },
  };
}
