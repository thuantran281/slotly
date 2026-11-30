/**
 * Calendar-day helpers that work in any IANA zone, using only `Intl`.
 *
 * The booking and reschedule UIs send `from`/`to` instants to the
 * availability API, and the API interprets that range as a day in the
 * BUSINESS zone. Building the range from the browser's local midnight
 * shifted the day by one for anyone east of the business zone, so a
 * customer in Asia/Europe picking "Dec 1" for a New York salon got
 * "Nov 30" slots. These helpers always resolve the day in the business
 * zone, on the client, without pulling a date library into the bundle.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

/** Returns `timeZone` when it is a valid IANA zone, otherwise the host zone. */
export function resolveTimeZone(timeZone?: string | null): string {
  if (timeZone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone }).format();
      return timeZone;
    } catch {
      // Invalid zone: fall through to the host zone.
    }
  }

  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

type ZoneParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function partsInZone(date: Date, timeZone: string): ZoneParts {
  const parts = getFormatter(timeZone).formatToParts(date);
  const values: Record<string, number> = {};

  for (const part of parts) {
    if (part.type === "literal") continue;
    values[part.type] = Number(part.value);
  }

  return {
    year: values.year,
    month: values.month,
    day: values.day,
    // Some engines emit "24" for midnight when hour12 is false.
    hour: values.hour % 24,
    minute: values.minute,
    second: values.second,
  };
}

/** Offset of `timeZone` from UTC at the given instant, in milliseconds. */
function offsetMs(date: Date, timeZone: string): number {
  const parts = partsInZone(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - date.getTime() + date.getMilliseconds();
}

function parseDay(day: string): { year: number; month: number; date: number } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
    throw new RangeError(`Invalid calendar day: ${day}`);
  }
  const [year, month, date] = day.split("-").map(Number);
  return { year, month, date };
}

/** The UTC instant of local midnight for `day` in `timeZone`. */
function startOfDay(day: string, timeZone: string): Date {
  const { year, month, date } = parseDay(day);
  const utcGuess = Date.UTC(year, month - 1, date);

  // Sample the offset on both sides of the guess. A single two-pass
  // correction oscillates for zones whose DST transition happens at
  // midnight (America/Santiago), because the first correction lands on the
  // other side of the transition and the second "corrects" it backwards.
  const offsets = new Set<number>();
  for (const hours of [-26, 0, 26]) {
    offsets.add(offsetMs(new Date(utcGuess + hours * 3_600_000), timeZone));
  }

  const candidates = [...offsets]
    .map((offset) => utcGuess - offset)
    .sort((a, b) => a - b);

  let firstOnDay: number | null = null;
  for (const candidate of candidates) {
    const parts = partsInZone(new Date(candidate), timeZone);
    const sameDay =
      parts.year === year && parts.month === month && parts.day === date;
    if (!sameDay) continue;

    if (parts.hour === 0 && parts.minute === 0 && parts.second === 0) {
      return new Date(candidate);
    }
    if (firstOnDay === null) firstOnDay = candidate;
  }

  // DST gap at midnight: local 00:00 never exists, so the day starts at the
  // first real wall-clock time (e.g. 01:00), matching Luxon's startOf("day").
  if (firstOnDay !== null) return new Date(firstOnDay);

  // Defensive fallback for exotic transitions: walk minute by minute.
  for (let delta = -26 * 60; delta <= 26 * 60; delta += 1) {
    const candidate = utcGuess + delta * 60_000;
    const parts = partsInZone(new Date(candidate), timeZone);
    if (parts.year === year && parts.month === month && parts.day === date) {
      return new Date(candidate);
    }
  }

  return new Date(utcGuess);
}

function shiftDay(day: string, days: number): string {
  const { year, month, date } = parseDay(day);
  const shifted = new Date(Date.UTC(year, month - 1, date + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * UTC bounds of one business-zone calendar day, ready to send as the
 * availability API's `from`/`to` query params.
 */
export function dayRangeInZone(
  day: string,
  timeZone: string,
): { from: string; to: string } {
  const zone = resolveTimeZone(timeZone);
  return {
    from: startOfDay(day, zone).toISOString(),
    to: startOfDay(shiftDay(day, 1), zone).toISOString(),
  };
}

/** `YYYY-MM-DD` for the calendar day `date` falls on in `timeZone`. */
export function dateInZone(date: Date, timeZone: string): string {
  const parts = partsInZone(date, resolveTimeZone(timeZone));
  return [
    String(parts.year).padStart(4, "0"),
    String(parts.month).padStart(2, "0"),
    String(parts.day).padStart(2, "0"),
  ].join("-");
}

/** Today's `YYYY-MM-DD` in `timeZone`, not the host's calendar. */
export function todayInZone(timeZone: string, now = new Date()): string {
  return dateInZone(now, timeZone);
}
