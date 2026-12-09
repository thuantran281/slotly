import { NextResponse } from "next/server";
import {
  processEmailOutbox,
  pruneSentEmails,
} from "@/server/email-outbox";
import { reportError } from "@/server/report-error";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Retries queued notification emails. Vercel Cron calls this with
 * `Authorization: Bearer $CRON_SECRET`; without a secret the route is closed in
 * production and open in development for manual testing.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;

  if (secret) {
    const authorization = request.headers.get("authorization");
    if (authorization !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured" },
      { status: 503 },
    );
  }

  try {
    const result = await processEmailOutbox({ limit: 50 });
    const pruned = await pruneSentEmails();
    return NextResponse.json(
      { ...result, pruned },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    void reportError({
      source: "email-outbox:cron",
      error,
      method: "GET",
      path: "/api/cron/email-outbox",
    });
    return NextResponse.json(
      { error: "Email outbox failed" },
      { status: 500 },
    );
  }
}
