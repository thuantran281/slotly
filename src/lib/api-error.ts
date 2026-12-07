export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/**
 * Fetches JSON and turns non-2xx responses into an `ApiError` carrying the
 * server's message and status, so callers only handle one error shape.
 */
export async function getJson<T = unknown>(
  url: string,
  init?: RequestInit,
  fallback = "Request failed",
): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new ApiError(data.error || fallback, res.status);
  }
  return data;
}

/** Flattens a caught fetch/API error into a message for UI state. */
export function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}
