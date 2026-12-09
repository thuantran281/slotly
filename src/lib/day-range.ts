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
 *
 * The dashboard uses the same primitives so staff see salon time even when
 * they are travelling or their laptop is set to another zone.
 */

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatterCache.set(timeZone, formatter);
  return formatter;
}

/** Returns `timeZone` when it is a valid IANA zone, otherwise the host zone. */
export function resolveTimeZone(timeZone?: string | null): string {
  if (timeZone) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone }).format();
      return timeZone;
    } catch {
      // Invalid zone: fall through to the host zone.
    }
  }

  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

type WallTime = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

function partsInZone(date: Date, timeZone: string): WallTime {
  const parts = getFormatter(timeZone).formatToParts(date);
  const values: Record<string, number> = {};

  for (const part of parts) {
    if (part.type === 'literal') continue;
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
  const [year, month, date] = day.split('-').map(Number);
  return { year, month, date };
}

/** `YYYY-MM-DD` shifted by `days`, using calendar arithmetic only. */
export function addDaysToDay(day: string, days: number): string {
  const { year, month, date } = parseDay(day);
  const shifted = new Date(Date.UTC(year, month - 1, date + days));
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Sunday-start week containing `day`, matching the dashboard's existing UI. */
export function startOfWeekDay(day: string): string {
  const { year, month, date } = parseDay(day);
  const weekday = new Date(Date.UTC(year, month - 1, date)).getUTCDay();
  return addDaysToDay(day, -weekday);
}

function wallTimeCandidates(utcGuess: number, timeZone: string): number[] {
  // Sample the offset on both sides of the guess. A single two-pass
  // correction oscillates for zones whose DST transition happens at
  // midnight (America/Santiago), because the first correction lands on the
  // other side of the transition and the second "corrects" it backwards.
  const offsets = new Set<number>();
  for (const hours of [-26, 0, 26]) {
    offsets.add(offsetMs(new Date(utcGuess + hours * 3_600_000), timeZone));
  }
  return [...offsets].map((offset) => utcGuess - offset).sort((a, b) => a - b);
}

function sameWallTime(
  timestamp: number,
  expected: WallTime,
  timeZone: string,
): boolean {
  const parts = partsInZone(new Date(timestamp), timeZone);
  return (
    parts.year === expected.year &&
    parts.month === expected.month &&
    parts.day === expected.day &&
    parts.hour === expected.hour &&
    parts.minute === expected.minute &&
    parts.second === expected.second
  );
}

/**
 * Resolves a wall-clock time in `timeZone` to a UTC instant.
 *
 * Repeated times (DST fall-back) resolve to their first occurrence; skipped
 * times (DST spring-forward) resolve to the first instant on the same local
 * day, which is how Luxon's `startOf("day")` behaves for a midnight gap.
 */
function resolveWallTime(expected: WallTime, timeZone: string): number {
  const utcGuess = Date.UTC(
    expected.year,
    expected.month - 1,
    expected.day,
    expected.hour,
    expected.minute,
    expected.second,
  );

  const candidates = wallTimeCandidates(utcGuess, timeZone);
  for (const candidate of candidates) {
    if (sameWallTime(candidate, expected, timeZone)) return candidate;
  }

  // DST gap: the requested wall time never exists. Pick the first real time
  // at or after it on the same local day (02:30 becomes 03:30), which also
  // handles a skipped midnight by returning the day's first real instant.
  let next: { timestamp: number; parts: WallTime } | null = null;
  for (const candidate of candidates) {
    const parts = partsInZone(new Date(candidate), timeZone);
    if (
      parts.year !== expected.year ||
      parts.month !== expected.month ||
      parts.day !== expected.day
    ) {
      continue;
    }

    const atOrAfter =
      parts.hour > expected.hour ||
      (parts.hour === expected.hour &&
        (parts.minute > expected.minute ||
          (parts.minute === expected.minute &&
            parts.second >= expected.second)));
    if (!atOrAfter) continue;

    if (
      !next ||
      parts.hour < next.parts.hour ||
      (parts.hour === next.parts.hour &&
        (parts.minute < next.parts.minute ||
          (parts.minute === next.parts.minute &&
            parts.second < next.parts.second)))
    ) {
      next = { timestamp: candidate, parts };
    }
  }

  if (next) return next.timestamp;

  return candidates[0];
}

/** The UTC instant of local midnight for `day` in `timeZone`. */
function startOfDay(day: string, timeZone: string): Date {
  const { year, month, date } = parseDay(day);
  return new Date(
    resolveWallTime(
      { year, month, day: date, hour: 0, minute: 0, second: 0 },
      timeZone,
    ),
  );
}

/**
 * UTC bounds of `days` business-zone calendar days starting at `startDay`,
 * ready to send as API `from`/`to` query params.
 */
export function daySpanInZone(
  startDay: string,
  days: number,
  timeZone: string,
): { from: string; to: string } {
  const zone = resolveTimeZone(timeZone);
  return {
    from: startOfDay(startDay, zone).toISOString(),
    to: startOfDay(addDaysToDay(startDay, days), zone).toISOString(),
  };
}

/** UTC bounds of one business-zone calendar day. */
export function dayRangeInZone(
  day: string,
  timeZone: string,
): { from: string; to: string } {
  return daySpanInZone(day, 1, timeZone);
}

/**
 * Converts an `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`) to
 * the UTC instant it represents in `timeZone`.
 */
export function wallTimeToInstant(
  localDateTime: string,
  timeZone: string,
): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    localDateTime,
  );
  if (!match) {
    throw new RangeError(`Invalid local date-time: ${localDateTime}`);
  }

  const [, year, month, day, hour, minute, second] = match;
  return new Date(
    resolveWallTime(
      {
        year: Number(year),
        month: Number(month),
        day: Number(day),
        hour: Number(hour),
        minute: Number(minute),
        second: Number(second ?? 0),
      },
      resolveTimeZone(timeZone),
    ),
  );
}

/** `YYYY-MM-DD` for the calendar day `date` falls on in `timeZone`. */
export function dateInZone(date: Date, timeZone: string): string {
  const parts = partsInZone(date, resolveTimeZone(timeZone));
  return [
    String(parts.year).padStart(4, '0'),
    String(parts.month).padStart(2, '0'),
    String(parts.day).padStart(2, '0'),
  ].join('-');
}

/** Today's `YYYY-MM-DD` in `timeZone`, not the host's calendar. */
export function todayInZone(timeZone: string, now = new Date()): string {
  return dateInZone(now, timeZone);
}

/**
 * Formats a `YYYY-MM-DD` calendar day without letting a time zone shift it.
 * Use this for day headers and week labels, which are already resolved dates.
 */
export function formatDayLabel(
  day: string,
  options: Intl.DateTimeFormatOptions,
  locale = 'en-US',
): string {
  const { year, month, date } = parseDay(day);
  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, date)));
}
