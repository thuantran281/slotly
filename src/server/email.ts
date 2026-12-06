import { DateTime } from "luxon";
import { Resend } from "resend";

import { businessZone } from "@/lib/timezone";
import { reportError } from "@/server/report-error";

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

function siteOrigin(): string {
  const configured = process.env.SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const vercelUrl = process.env.VERCEL_URL;
  if (vercelUrl) return `https://${vercelUrl.replace(/\/+$/, "")}`;

  return "http://localhost:3000";
}

function absoluteUrl(path: string): string {
  return new URL(path, `${siteOrigin()}/`).toString();
}

function formatStartsAt(startsAt: Date, timezone: string): string {
  return DateTime.fromJSDate(startsAt)
    .setZone(businessZone(timezone))
    .toFormat("cccc, LLLL d, yyyy 'at' h:mm a ZZZZ");
}

function senderAddress(value: string): string {
  const bracketed = value.match(/<([^>]+)>/);
  return (bracketed?.[1] ?? value).trim();
}

function emailConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY;
  const configuredFrom = process.env.BOOKING_FROM_EMAIL;
  if (!apiKey || !configuredFrom) return null;
  return { apiKey, from: senderAddress(configuredFrom) };
}

function reportMissingConfig(detail: string): void {
  if (process.env.NODE_ENV !== "production") return;
  void reportError({
    source: "email:config",
    message:
      "booking email skipped: missing RESEND_API_KEY or BOOKING_FROM_EMAIL",
    detail,
  });
}

type OutgoingEmail = {
  kind: string;
  bookingId: string;
  to: string | string[];
  subject: string;
  text: string;
  dev?: Record<string, unknown>;
};

/**
 * Sends one message through Resend, or logs it in development when email is
 * not configured. Throws when Resend rejects the message so callers can decide
 * whether the surrounding action should survive; bookings always do.
 */
async function deliverEmail(email: OutgoingEmail): Promise<void> {
  const config = emailConfig();

  if (!config) {
    reportMissingConfig(`booking ${email.bookingId}`);
    if (process.env.NODE_ENV !== "production") {
      console.log(`[email] dev ${email.kind}`, {
        bookingId: email.bookingId,
        to: email.to,
        ...email.dev,
      });
    }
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

export async function sendBookingConfirmation(
  input: BookingConfirmationInput,
): Promise<void> {
  const manageUrl = absoluteUrl(input.managePath);

  await deliverEmail({
    kind: "booking confirmation",
    bookingId: input.bookingId,
    to: input.to,
    subject: `Your booking at ${input.businessName}`,
    text: [
      `Hi ${input.customerName},`,
      "",
      `Your booking at ${input.businessName} is confirmed.`,
      "",
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `When: ${formatStartsAt(input.startsAt, input.timezone)}`,
      "",
      "Manage or cancel your booking here:",
      manageUrl,
      "",
      "Treat this link like a password. Anyone with it can manage this booking.",
    ].join("\n"),
    dev: { manageUrl },
  });
}

export function buildBookingCancellation(
  input: BookingCancellationInput,
  rebookUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Your booking at ${input.businessName} was cancelled`,
    text: [
      `Hi ${input.customerName},`,
      "",
      `Your booking at ${input.businessName} has been cancelled.`,
      "",
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.startsAt, input.timezone)}`,
      "",
      "Want to book again?",
      rebookUrl,
    ].join("\n"),
  };
}

export async function sendBookingCancellation(
  input: BookingCancellationInput,
): Promise<void> {
  const rebookUrl = absoluteUrl(input.rebookPath);
  const { subject, text } = buildBookingCancellation(input, rebookUrl);

  await deliverEmail({
    kind: "booking cancellation",
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { rebookUrl },
  });
}

export function buildBookingReschedule(
  input: BookingRescheduleInput,
  manageUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Your booking at ${input.businessName} has moved`,
    text: [
      `Hi ${input.customerName},`,
      "",
      `Your booking at ${input.businessName} has been moved.`,
      "",
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.previousStartsAt, input.timezone)}`,
      `Now: ${formatStartsAt(input.startsAt, input.timezone)}`,
      "",
      "Manage or cancel your booking here:",
      manageUrl,
      "",
      "Treat this link like a password. Anyone with it can manage this booking.",
    ].join("\n"),
  };
}

export async function sendBookingReschedule(
  input: BookingRescheduleInput,
): Promise<void> {
  const manageUrl = absoluteUrl(input.managePath);
  const { subject, text } = buildBookingReschedule(input, manageUrl);

  await deliverEmail({
    kind: "booking reschedule",
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: {
      manageUrl,
      previousStartsAt: input.previousStartsAt.toISOString(),
    },
  });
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
  if (input.notes) lines.push("", `Notes: ${input.notes}`);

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
    "",
    `Service: ${input.serviceName}`,
    `Stylist: ${input.stylistName}`,
    `When: ${formatStartsAt(input.startsAt, input.timezone)}`,
    "",
    ...customerLines(input),
    "",
    "Open the dashboard:",
    dashboardUrl,
  ];

  return {
    subject: `New booking: ${input.customerName} - ${input.serviceName}`,
    text: lines.join("\n"),
  };
}

export async function sendStaffBookingNotification(
  input: StaffBookingNotificationInput,
): Promise<void> {
  if (input.to.length === 0) return;

  const dashboardUrl = absoluteUrl(input.dashboardPath);
  const { subject, text } = buildStaffNotification(input, dashboardUrl);

  await deliverEmail({
    kind: "staff notification",
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { dashboardUrl },
  });
}

export function buildStaffCancellation(
  input: StaffBookingCancellationInput,
  dashboardUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Booking cancelled: ${input.customerName} - ${input.serviceName}`,
    text: [
      `A booking at ${input.businessName} was cancelled.`,
      "",
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.startsAt, input.timezone)}`,
      "",
      ...customerLines(input),
      "",
      "Open the dashboard:",
      dashboardUrl,
    ].join("\n"),
  };
}

export function buildStaffReschedule(
  input: StaffBookingRescheduleInput,
  dashboardUrl: string,
): { subject: string; text: string } {
  return {
    subject: `Booking moved: ${input.customerName} - ${input.serviceName}`,
    text: [
      `A booking at ${input.businessName} was rescheduled.`,
      "",
      `Service: ${input.serviceName}`,
      `Stylist: ${input.stylistName}`,
      `Was: ${formatStartsAt(input.previousStartsAt, input.timezone)}`,
      `Now: ${formatStartsAt(input.startsAt, input.timezone)}`,
      "",
      ...customerLines(input),
      "",
      "Open the dashboard:",
      dashboardUrl,
    ].join("\n"),
  };
}

async function sendStaffChange(
  kind: string,
  input: StaffBookingChangeBase,
  build: (dashboardUrl: string) => { subject: string; text: string },
): Promise<void> {
  if (input.to.length === 0) return;

  const dashboardUrl = absoluteUrl(input.dashboardPath);
  const { subject, text } = build(dashboardUrl);

  await deliverEmail({
    kind,
    bookingId: input.bookingId,
    to: input.to,
    subject,
    text,
    dev: { dashboardUrl },
  });
}

export async function sendStaffBookingCancellation(
  input: StaffBookingCancellationInput,
): Promise<void> {
  await sendStaffChange("staff cancellation", input, (dashboardUrl) =>
    buildStaffCancellation(input, dashboardUrl),
  );
}

export async function sendStaffBookingReschedule(
  input: StaffBookingRescheduleInput,
): Promise<void> {
  await sendStaffChange("staff reschedule", input, (dashboardUrl) =>
    buildStaffReschedule(input, dashboardUrl),
  );
}
