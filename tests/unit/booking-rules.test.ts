import { describe, expect, it } from "vitest";
import {
  bookingPriceCents,
  canModifyBooking,
  canTransition,
  isActiveStatus,
} from "../../src/lib/booking-rules";

const now = new Date("2026-03-02T12:00:00.000Z");

describe("booking rules", () => {
  it("treats only PENDING and CONFIRMED as active", () => {
    expect(isActiveStatus("PENDING")).toBe(true);
    expect(isActiveStatus("CONFIRMED")).toBe(true);
    expect(isActiveStatus("CANCELLED")).toBe(false);
    expect(isActiveStatus("COMPLETED")).toBe(false);
  });

  it("allows modification exactly at the 24h cutoff", () => {
    const startsAt = new Date("2026-03-03T12:00:00.000Z");

    expect(canModifyBooking({ status: "CONFIRMED", startsAt, now })).toBe(true);
  });

  it("rejects modification inside the cutoff and for inactive bookings", () => {
    const justInside = new Date("2026-03-03T11:59:00.000Z");
    const outside = new Date("2026-03-03T13:00:00.000Z");

    expect(canModifyBooking({ status: "CONFIRMED", startsAt: justInside, now })).toBe(false);
    expect(canModifyBooking({ status: "CANCELLED", startsAt: outside, now })).toBe(false);
  });

  it("allows only the defined status transitions", () => {
    expect(canTransition("CONFIRMED", "CANCELLED")).toBe(true);
    expect(canTransition("CONFIRMED", "COMPLETED")).toBe(true);
    expect(canTransition("PENDING", "CONFIRMED")).toBe(true);
    expect(canTransition("CANCELLED", "CONFIRMED")).toBe(false);
    expect(canTransition("COMPLETED", "NO_SHOW")).toBe(false);
  });

  it("derives price from the service record", () => {
    expect(bookingPriceCents({ priceCents: 3500 })).toBe(3500);
  });
});
