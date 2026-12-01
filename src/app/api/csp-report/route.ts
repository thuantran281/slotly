import { NextResponse } from "next/server";
import { parseCspReports } from "@/lib/csp-report";
import { clientIp } from "@/lib/rate-limit";
import { enforceRateLimit, rateLimitedResponse } from "@/server/rate-limit";
import { reportError } from "@/server/report-error";

/** Big enough for a real report, small enough that spam cannot cost much. */
const MAX_BODY_BYTES = 16 * 1024;
const WINDOW_MS = 10 * 60_000;
const LIMIT = 60;

export async function POST(request: Request) {
  const limited = await enforceRateLimit(`csp:ip:${clientIp(request)}`, {
    limit: LIMIT,
    windowMs: WINDOW_MS,
  });
  if (!limited.allowed) return rateLimitedResponse(limited);

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    return new NextResponse(null, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 400 });
  }

  const violations = parseCspReports(body);
  for (const violation of violations) {
    await reportError({
      source: "csp",
      message: violation.directive,
      detail: violation.blockedUri
        ? `blocked ${violation.blockedUri}`
        : undefined,
      path: violation.documentPath,
    });
  }

  // Always 204: the browser ignores the response, and a noisy page must not
  // produce its own error stream.
  return new NextResponse(null, { status: 204 });
}
