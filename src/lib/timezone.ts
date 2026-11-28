import { DateTime } from "luxon";

export const DEFAULT_TIMEZONE = "America/New_York";

export function isValidTimeZone(timezone: string): boolean {
  return DateTime.now().setZone(timezone).isValid;
}

export function businessZone(timezone: string | null | undefined): string {
  return timezone && isValidTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
}

export function zoned(date: Date, timezone: string): DateTime {
  return DateTime.fromJSDate(date).setZone(businessZone(timezone));
}

/** Local wall-clock label, without offset, for display. */
export function toLocalISO(date: Date, timezone: string): string {
  return zoned(date, timezone).toFormat("yyyy-MM-dd'T'HH:mm");
}

/** Luxon weekday is 1=Mon..7=Sun; our rules use 0=Sun..6=Sat. */
export function toRuleWeekday(luxonWeekday: number): number {
  return luxonWeekday % 7;
}
