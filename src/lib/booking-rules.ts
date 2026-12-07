export type ActiveStatus = "PENDING" | "CONFIRMED" | "IN_PROGRESS";
export type TerminalStatus = "CANCELLED" | "COMPLETED" | "NO_SHOW";

export const ACTIVE_STATUSES = ["PENDING", "CONFIRMED", "IN_PROGRESS"] as const;

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_PROGRESS", "CANCELLED", "COMPLETED", "NO_SHOW"],
  IN_PROGRESS: ["COMPLETED", "NO_SHOW"],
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
    (input.status === "PENDING" || input.status === "CONFIRMED") &&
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
