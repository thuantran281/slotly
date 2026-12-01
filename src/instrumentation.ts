import type { Instrumentation } from "next";
import { reportError } from "./server/report-error";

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
