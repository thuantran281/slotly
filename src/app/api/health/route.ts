import { pingDatabase } from "@/server/health";
import { reportError } from "@/server/report-error";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * A failing health check is usually a monitor hitting every 30 seconds, so
 * reports are throttled per instance. The HTTP status is still 503 on every
 * request; only the webhook/log line is damped.
 */
const REPORT_COOLDOWN_MS = 5 * 60_000;
let lastFailureReportedAt = 0;

function reportFailure(error: unknown): void {
  const now = Date.now();
  if (now - lastFailureReportedAt < REPORT_COOLDOWN_MS) return;
  lastFailureReportedAt = now;
  void reportError({ source: "health:database", error });
}

export async function GET() {
  try {
    const latencyMs = await pingDatabase();
    return Response.json(
      { ok: true, database: "up", latencyMs },
      { headers: NO_STORE },
    );
  } catch (error) {
    reportFailure(error);
    return Response.json(
      { ok: false, database: "down" },
      { status: 503, headers: NO_STORE },
    );
  }
}
