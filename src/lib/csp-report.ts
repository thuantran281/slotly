/**
 * Parses CSP violation reports into a small, safe shape.
 *
 * Browsers send two formats: the legacy `{"csp-report": {...}}` body declared
 * by `report-uri`, and the Reporting API's `[{ "type": "csp-violation", ... }]`
 * body. Only the fields worth alerting on are kept, and every string is run
 * through {@link sanitizeMessage} because `script-sample` can contain page
 * content and `blocked-uri` can be enormous.
 */

import { sanitizeMessage, scrubPath } from "./error-report";

export type CspViolation = {
  /** The directive that was violated, e.g. `script-src-elem`. */
  directive: string;
  /** What the browser blocked. May be `inline`, `eval`, or a URL. */
  blockedUri?: string;
  /** Path of the protected page, with bearer tokens removed. */
  documentPath?: string;
  /** `enforce` or `report`; we only send report-only policies today. */
  disposition?: string;
};

const MAX_URI = 200;
const MAX_DIRECTIVE = 80;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, max = MAX_URI): string | undefined {
  if (typeof value !== "string") return undefined;
  const clean = sanitizeMessage(value, max);
  return clean || undefined;
}

function path(value: unknown): string | undefined {
  const raw = text(value, 400);
  if (!raw) return undefined;

  let pathname = raw;
  try {
    // `document-uri` / `documentURL` are absolute in practice, but a path is
    // still valid input and should not be lost.
    pathname = new URL(raw).pathname;
  } catch {
    // Relative path: use it as-is.
  }

  return scrubPath(pathname).slice(0, MAX_URI);
}

function fromLegacy(report: Record<string, unknown>): CspViolation {
  return {
    directive:
      text(report["effective-directive"], MAX_DIRECTIVE) ??
      text(report["violated-directive"], MAX_DIRECTIVE) ??
      "unknown",
    blockedUri: text(report["blocked-uri"]),
    documentPath: path(report["document-uri"]),
    disposition: text(report.disposition, 20),
  };
}

function fromModern(report: Record<string, unknown>): CspViolation {
  return {
    directive:
      text(report.effectiveDirective, MAX_DIRECTIVE) ??
      text(report.violatedDirective, MAX_DIRECTIVE) ??
      "unknown",
    blockedUri: text(report.blockedURL),
    documentPath: path(report.documentURL),
    disposition: text(report.disposition, 20),
  };
}

/** Returns `[]` for anything that is not a recognised CSP report. */
export function parseCspReports(input: unknown): CspViolation[] {
  const items = Array.isArray(input) ? input : [input];
  const violations: CspViolation[] = [];

  for (const item of items.slice(0, 5)) {
    if (!isRecord(item)) continue;

    const legacy = item["csp-report"];
    if (isRecord(legacy)) {
      violations.push(fromLegacy(legacy));
      continue;
    }

    if (item.type === "csp-violation" && isRecord(item.body)) {
      violations.push(fromModern(item.body));
    }
  }

  return violations;
}
