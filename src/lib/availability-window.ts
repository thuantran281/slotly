/**
 * Shared bounds for availability queries. The slot engine expands weekly rules
 * day by day, so an unbounded range would let one request burn CPU for years of
 * calendar days. Matches the 60-day booking window with a small margin for
 * timezone boundaries.
 */
export const MAX_AVAILABILITY_RANGE_DAYS = 62;
export const MAX_AVAILABILITY_RANGE_MS =
  MAX_AVAILABILITY_RANGE_DAYS * 24 * 60 * 60_000;
