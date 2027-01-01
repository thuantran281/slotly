export type ActiveStatus = 'PENDING' | 'CONFIRMED' | 'IN_PROGRESS';
export type TerminalStatus = 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';

/** Sentinel passed by the booking flow when the customer has no stylist preference. */
export const ANY_STYLIST_ID = 'any';

export const ACTIVE_STATUSES = ['PENDING', 'CONFIRMED', 'IN_PROGRESS'] as const;

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['IN_PROGRESS', 'CANCELLED', 'COMPLETED', 'NO_SHOW'],
  IN_PROGRESS: ['COMPLETED', 'NO_SHOW'],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export function isActiveStatus(status: string): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

/** Customer cancel/reschedule are allowed while start - now >= cutoff and the appointment has not started. */
export function canModifyBooking(input: {
  status: string;
  startsAt: Date;
  now: Date;
  cutoffHours?: number;
}): boolean {
  const cutoffMs = (input.cutoffHours ?? 24) * 3_600_000;
  return (
    (input.status === 'PENDING' || input.status === 'CONFIRMED') &&
    input.startsAt.getTime() - input.now.getTime() >= cutoffMs
  );
}

export function canTransition(from: string, to: string): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Staff can cancel or move an active upcoming booking without the customer's
 * 24-hour cutoff, but not once the appointment has started.
 */
export function canStaffModifyBooking(input: {
  status: string;
  startsAt: Date;
  now: Date;
}): boolean {
  return (
    (input.status === 'PENDING' || input.status === 'CONFIRMED') &&
    input.startsAt.getTime() > input.now.getTime()
  );
}

/** Staff may check in or complete shortly before the start, but cannot no-show early. */
export const EARLY_STATUS_GRACE_MIN = 15;

export function canChangeStatusNow(input: {
  status: string;
  startsAt: Date;
  now: Date;
  earlyGraceMin?: number;
}): boolean {
  const graceMs = (input.earlyGraceMin ?? EARLY_STATUS_GRACE_MIN) * 60_000;
  if (input.status === 'IN_PROGRESS' || input.status === 'COMPLETED') {
    return input.now.getTime() >= input.startsAt.getTime() - graceMs;
  }
  if (input.status === 'NO_SHOW') {
    return input.now.getTime() >= input.startsAt.getTime();
  }
  return false;
}

/** Price always comes from the Service record, never from the client. */
export function bookingPriceCents(service: { priceCents: number }): number {
  return service.priceCents;
}
