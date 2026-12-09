import {
  buildErrorReport,
  type ErrorReport,
  type ErrorReportInput,
} from '@/lib/error-report';

function chatText(report: ErrorReport): string {
  const where = [report.method, report.path ?? report.routePath]
    .filter(Boolean)
    .join(' ');
  const suffix = where ? ` (${where})` : '';
  return `[${report.source}] ${report.message}${suffix}`;
}

/**
 * Records an error and, when `ERROR_WEBHOOK_URL` is set, forwards it.
 *
 * `text` and `content` carry the same summary so a Slack or Discord webhook
 * works without extra configuration; each ignores the field it does not use.
 * The whole body is still structured, for anything that wants the full report.
 *
 * Never throws: monitoring must not turn a handled failure into a crash.
 */
export async function reportError(
  input: ErrorReportInput,
): Promise<ErrorReport> {
  const report = buildErrorReport(input);
  console.error(JSON.stringify(report));

  const webhook = process.env.ERROR_WEBHOOK_URL;
  if (webhook) {
    try {
      const text = chatText(report);
      await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...report, text, content: text }),
        signal: AbortSignal.timeout(2_500),
      });
    } catch {
      console.error(
        JSON.stringify({
          at: new Date().toISOString(),
          level: 'error',
          source: 'monitoring',
          message: 'error webhook delivery failed',
        }),
      );
    }
  }

  return report;
}
