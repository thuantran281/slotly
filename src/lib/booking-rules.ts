export type ActiveStatus = "PENDING" | "CONFIRMED";
export type TerminalStatus = "CANCELLED" | "COMPLETED" | "NO_SHOW";

const ACTIVE_STATUSES: string[] = ["PENDING", "CONFIRMED"];

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["CANCELLED", "COMPLETED", "NO_SHOW"],
  CANCELLED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export function isActiveStatus(status: string): boolean {
  return ACTIVE_STATUSES.includes(status);
}

/** Cancel/reschedule are allowed while start - now >= cutoff. */
export function canModifyBooking(input: {
  status: string;
  startsAt: Date;
  now: Date;
  cutoffHours?: number;
}): boolean {
  const cutoffMs = (input.cutoffHours ?? 24) * 3_600_000;
  return (
    isActiveStatus(input.status) &&
    input.startsAt.getTime() - input.now.getTime() >= cutoffMs
  );
}

export function canTransition(from: string, to: string): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

/** Price always comes from the Service record, never from the client. */
export function bookingPriceCents(service: { priceCents: number }): number {
  return service.priceCents;
}
