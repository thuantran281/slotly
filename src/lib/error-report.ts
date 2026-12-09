/**
 * Shared shape for error reports, plus the redaction the reports rely on.
 *
 * Reports go to the server log as one JSON line and, when configured, to a
 * webhook. Both destinations are outside the app, so nothing that identifies a
 * customer or grants access may be included: paths are scrubbed of bearer
 * tokens, and email addresses are replaced in messages.
 */

export type ErrorReport = {
  at: string;
  level: 'error';
  source: string;
  message: string;
  detail?: string;
  digest?: string;
  method?: string;
  path?: string;
  routePath?: string;
  routeType?: string;
  routerKind?: string;
};

const MAX_MESSAGE = 500;
const MAX_SOURCE = 80;
const MAX_DETAIL = 200;

/**
 * Drops the query string and replaces bearer tokens in the path.
 * `/b/abc123?x=1` becomes `/b/[token]`.
 */
export function scrubPath(input: string): string {
  const pathname = input.split('?')[0].split('#')[0];
  return pathname
    .replace(/\/b\/[^/]+/g, '/b/[token]')
    .replace(/\/api\/public\/bookings\/[^/]+/g, '/api/public/bookings/[token]');
}

/** Collapses whitespace, strips control characters, and redacts emails. */
export function sanitizeMessage(input: string, max = MAX_MESSAGE): string {
  return input
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function readDigest(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('digest' in error)) {
    return undefined;
  }
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === 'string' && digest ? digest : undefined;
}

export function describeError(error: unknown): {
  message: string;
  digest?: string;
} {
  if (error instanceof Error) {
    return {
      message: error.message || error.name || 'Error',
      digest: readDigest(error),
    };
  }

  if (typeof error === 'string') {
    return { message: error };
  }

  try {
    return { message: JSON.stringify(error) ?? String(error) };
  } catch {
    return { message: String(error) };
  }
}

export type ErrorReportInput = {
  source: string;
  error?: unknown;
  message?: string;
  detail?: string;
  digest?: string;
  method?: string;
  path?: string;
  routePath?: string;
  routeType?: string;
  routerKind?: string;
  now?: Date;
};

export function buildErrorReport(input: ErrorReportInput): ErrorReport {
  const described =
    input.error !== undefined
      ? describeError(input.error)
      : { message: input.message ?? 'Unknown error' };

  const report: ErrorReport = {
    at: (input.now ?? new Date()).toISOString(),
    level: 'error',
    source: sanitizeMessage(input.source, MAX_SOURCE) || 'unknown',
    message: sanitizeMessage(described.message) || 'Unknown error',
  };

  const digest = input.digest ?? described.digest;
  if (digest) report.digest = sanitizeMessage(digest, 100);
  if (input.detail) report.detail = sanitizeMessage(input.detail, MAX_DETAIL);
  if (input.method) report.method = input.method.toUpperCase().slice(0, 10);
  if (input.path) report.path = scrubPath(input.path).slice(0, 200);
  if (input.routePath)
    report.routePath = scrubPath(input.routePath).slice(0, 200);
  if (input.routeType) report.routeType = input.routeType.slice(0, 20);
  if (input.routerKind) report.routerKind = input.routerKind.slice(0, 20);

  return report;
}
