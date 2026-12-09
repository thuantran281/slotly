export type CalendarEventStatus = 'CONFIRMED' | 'CANCELLED' | 'TENTATIVE';

export interface CalendarEventInput {
  /** Stable id; the event stays the same after a reschedule. */
  uid: string;
  startsAt: Date;
  endsAt: Date;
  summary: string;
  description: string;
  location?: string;
  status?: CalendarEventStatus;
  /** Injected for deterministic tests. */
  now?: Date;
}

/** RFC 5545 UTC timestamp: 20261214T140000Z */
function utcStamp(date: Date): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

/** Escape text values so commas, semicolons, newlines and backslashes survive. */
export function escapeCalendarText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Fold a content line at 75 octets, continuing with a single leading space.
 * Counts UTF-8 bytes rather than characters so non-ASCII names stay valid.
 */
function foldLine(line: string): string[] {
  const encoder = new TextEncoder();
  const folded: string[] = [];
  let current = '';
  let bytes = 0;

  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75 && current.length > 0) {
      folded.push(current);
      current = ` ${char}`;
      bytes = 1 + size;
    } else {
      current += char;
      bytes += size;
    }
  }

  folded.push(current);
  return folded;
}

/**
 * Build a single-event iCalendar file. Times are always written in UTC, so the
 * customer's calendar app renders them in their own zone.
 */
export function buildCalendarEvent(event: CalendarEventInput): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Slotly//Booking//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.uid}@slotly`,
    `DTSTAMP:${utcStamp(event.now ?? new Date())}`,
    `DTSTART:${utcStamp(event.startsAt)}`,
    `DTEND:${utcStamp(event.endsAt)}`,
    `SUMMARY:${escapeCalendarText(event.summary)}`,
    `DESCRIPTION:${escapeCalendarText(event.description)}`,
    ...(event.location
      ? [`LOCATION:${escapeCalendarText(event.location)}`]
      : []),
    `STATUS:${event.status ?? 'CONFIRMED'}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.flatMap(foldLine).join('\r\n')}\r\n`;
}
