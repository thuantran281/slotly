import type { Instrumentation } from 'next';
import { validateSessionSecret } from './lib/session-secret';
import { reportError } from './server/report-error';

/**
 * Fail fast when the deployment is missing a strong session secret. Without
 * this check a short secret would silently sign forgeable staff sessions.
 */
export function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    (process.env.NODE_ENV === 'production' || process.env.VERCEL)
  ) {
    const problem = validateSessionSecret(process.env.SESSION_SECRET);
    if (problem) {
      throw new Error(`Invalid session configuration: ${problem}`);
    }
  }
}

/**
 * Catches server errors that escaped a route handler or a Server Component.
 * Errors the handlers catch themselves are reported at the catch site.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  await reportError({
    source: `request:${context.routeType}`,
    error,
    method: request.method,
    path: request.path,
    routePath: context.routePath,
    routeType: context.routeType,
    routerKind: context.routerKind,
  });
};
