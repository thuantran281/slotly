import { describe, expect, it } from "vitest";
import { buildCalendarEvent, escapeCalendarText } from "../../src/lib/ics";

const base = {
  uid: "booking-1",
  startsAt: new Date("2026-12-14T14:00:00.000Z"),
  endsAt: new Date("2026-12-14T14:30:00.000Z"),
  summary: "Haircut at Fade & Co.",
  description: "Service: Haircut",
  now: new Date("2026-12-09T09:00:00.000Z"),
};

function unfold(ics: string): string {
  return ics.replace(/\r\n /g, "");
}

describe("buildCalendarEvent", () => {
  it("writes a single UTC event with CRLF line endings", () => {
    const ics = buildCalendarEvent(base);

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("UID:booking-1@slotly");
    expect(ics).toContain("DTSTAMP:20261209T090000Z");
    expect(ics).toContain("DTSTART:20261214T140000Z");
    expect(ics).toContain("DTEND:20261214T143000Z");
    expect(ics).toContain("SUMMARY:Haircut at Fade & Co.");
    expect(ics).toContain("STATUS:CONFIRMED");
    expect(ics).not.toContain("\n\n");
  });

  it("marks a cancelled booking as cancelled", () => {
    const ics = buildCalendarEvent({ ...base, status: "CANCELLED" });
    expect(ics).toContain("STATUS:CANCELLED");
  });

  it("escapes commas, semicolons, newlines, and backslashes", () => {
    const ics = buildCalendarEvent({
      ...base,
      description: "Line one\nLine two; with, commas\\and a slash",
    });

    expect(ics).toContain(
      "DESCRIPTION:Line one\\nLine two\\; with\\, commas\\\\and a slash",
    );
  });

  it("folds long lines and can be unfolded back to the original", () => {
    const description = `Stylist: Maya ${"very ".repeat(30)}long note`;
    const ics = buildCalendarEvent({ ...base, description });

    for (const line of ics.split("\r\n").filter(Boolean)) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }

    expect(unfold(ics)).toContain(`DESCRIPTION:${description}`);
  });
});

describe("escapeCalendarText", () => {
  it("is idempotent for ordinary text", () => {
    expect(escapeCalendarText("Haircut at Fade & Co.")).toBe(
      "Haircut at Fade & Co.",
    );
  });
});
