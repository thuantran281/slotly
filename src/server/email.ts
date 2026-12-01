import { DateTime } from "luxon";
import { Resend } from "resend";

import { businessZone } from "@/lib/timezone";
import { reportError } from "@/server/report-error";

export type BookingConfirmationInput = {
  bookingId: string;
  to: string;
  customerName: string;
  businessName: string;
  serviceName: string;
  stylistName: string;
  startsAt: Date;
  timezone: string;
  managePath: string;
};

function siteOrigin(): string {
  const configured = process.env.SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");

  const vercelUrl = process.env.VERCEL_URL;
  if (vercelUrl) return `https://${vercelUrl.replace(/\/+$/, "")}`;

  return "http://localhost:3000";
}

function absoluteManageUrl(managePath: string): string {
  return new URL(managePath, `${siteOrigin()}/`).toString();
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

export async function sendBookingConfirmation(
  input: BookingConfirmationInput,
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const configuredFrom = process.env.BOOKING_FROM_EMAIL;
  const manageUrl = absoluteManageUrl(input.managePath);

  if (!apiKey || !configuredFrom) {
    if (process.env.NODE_ENV === "production") {
      void reportError({
        source: "email:config",
        message:
          "booking confirmation skipped: missing RESEND_API_KEY or BOOKING_FROM_EMAIL",
        detail: `booking ${input.bookingId}`,
      });
      return;
    }

    console.log("[email] dev booking confirmation", {
      bookingId: input.bookingId,
      to: input.to,
      manageUrl,
    });
    return;
  }

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from: `Slotly <${senderAddress(configuredFrom)}>`,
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
  });

  if (error) {
    throw new Error(`Resend rejected booking confirmation: ${error.message}`);
  }
}
