import { describe, expect, it } from 'vitest';
import {
  buildSecurityHeaders,
  type HeaderRule,
} from '../../src/lib/security-headers';

function header(
  rules: HeaderRule[],
  source: string,
  key: string,
): string | undefined {
  return rules
    .find((rule) => rule.source === source)
    ?.headers.find((entry) => entry.key === key)?.value;
}

describe('buildSecurityHeaders', () => {
  it('sets the baseline hardening headers on every path', () => {
    const rules = buildSecurityHeaders({ production: true });
    expect(header(rules, '/:path*', 'X-Content-Type-Options')).toBe('nosniff');
    expect(header(rules, '/:path*', 'X-Frame-Options')).toBe('DENY');
    expect(header(rules, '/:path*', 'Referrer-Policy')).toBe(
      'strict-origin-when-cross-origin',
    );
    expect(header(rules, '/:path*', 'Permissions-Policy')).toContain(
      'camera=()',
    );
  });

  it('enforces frame-ancestors even though the full CSP is report-only', () => {
    const rules = buildSecurityHeaders({ production: true });
    expect(header(rules, '/:path*', 'Content-Security-Policy')).toContain(
      "frame-ancestors 'none'",
    );
    expect(
      header(rules, '/:path*', 'Content-Security-Policy-Report-Only'),
    ).toContain("frame-ancestors 'none'");
  });

  it("sends every policy's violations to the report endpoint", () => {
    const rules = buildSecurityHeaders({ production: true });
    expect(header(rules, '/:path*', 'Content-Security-Policy')).toContain(
      'report-uri /api/csp-report',
    );
    expect(
      header(rules, '/:path*', 'Content-Security-Policy-Report-Only'),
    ).toContain('report-uri /api/csp-report');
  });

  it('locks down the obvious CSP fallbacks', () => {
    const csp = header(
      buildSecurityHeaders({ production: true }),
      '/:path*',
      'Content-Security-Policy-Report-Only',
    );
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  it('adds HSTS only in production', () => {
    expect(
      header(
        buildSecurityHeaders({ production: true }),
        '/:path*',
        'Strict-Transport-Security',
      ),
    ).toContain('max-age=63072000');
    expect(
      header(
        buildSecurityHeaders({ production: false }),
        '/:path*',
        'Strict-Transport-Security',
      ),
    ).toBeUndefined();
  });

  it('allows eval only outside production, where React needs it', () => {
    expect(
      header(
        buildSecurityHeaders({ production: false }),
        '/:path*',
        'Content-Security-Policy-Report-Only',
      ),
    ).toContain("'unsafe-eval'");
    expect(
      header(
        buildSecurityHeaders({ production: true }),
        '/:path*',
        'Content-Security-Policy-Report-Only',
      ),
    ).not.toContain("'unsafe-eval'");
  });

  it('never leaks the manage token through a Referer header', () => {
    expect(
      header(
        buildSecurityHeaders({ production: true }),
        '/b/:path*',
        'Referrer-Policy',
      ),
    ).toBe('no-referrer');
  });
});
