import { NextResponse } from 'next/server';

/**
 * Errors that map to a client-facing response carry a numeric HTTP status
 * (`AuthError`, `OwnerCrudError`, `StaffBookingError`, `BookingError`,
 * `ManageBookingError`). Anything else is treated as an unexpected failure.
 */
export function isApiError(
  error: unknown,
): error is { status: number; message: string } {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { status?: unknown; message?: unknown };
  return (
    typeof candidate.status === 'number' &&
    Number.isInteger(candidate.status) &&
    candidate.status >= 400 &&
    candidate.status < 500 &&
    typeof candidate.message === 'string'
  );
}

export type ApiErrorContext = {
  /** Error-monitoring source, e.g. `public-bookings:create`. */
  source: string;
  /** HTTP method, used for the log line. */
  method: string;
  /** Request path as the framework sees it, e.g. `/api/staff/bookings`. */
  path: string;
};

/**
 * Shared error handling for API route handlers.
 *
 * Handled errors (bad request, not found, conflict, auth) pass their status and
 * message through to the client; anything unexpected is logged and answered with
 * a generic 500 so internals never leak through.
 */
export function apiErrorResponse(error: unknown, context: ApiErrorContext) {
  const headers = {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
  };
  if (isApiError(error)) {
    return NextResponse.json(
      { error: error.message },
      { status: error.status, headers },
    );
  }

  console.error(`${context.method} ${context.path} failed`, error);
  return NextResponse.json(
    { error: 'Internal server error' },
    { status: 500, headers },
  );
}
