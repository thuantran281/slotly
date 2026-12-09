/**
 * Response headers applied to every route.
 *
 * The CSP is sent as `Content-Security-Policy-Report-Only`: violations are
 * logged to the browser console but nothing is blocked, so a policy that is
 * too tight cannot take the site down. The one directive we enforce today is
 * `frame-ancestors`, via a minimal enforced policy plus `X-Frame-Options` for
 * older browsers, because the dashboard has destructive buttons and must not
 * be clickjackable.
 *
 * `'unsafe-inline'` is required because Next.js inlines bootstrap scripts and
 * styles without a nonce. Moving to a nonce-based policy means rendering
 * dynamically, which is a deliberate later step, not a header tweak.
 *
 * Both policies report to `/api/csp-report`, which logs and optionally forwards
 * the violation so a report-only rollout can be watched from outside a browser.
 */

export type HeaderRule = {
  source: string;
  headers: Array<{ key: string; value: string }>;
};

const REPORT_URI = 'report-uri /api/csp-report';

const ENFORCED_CSP = `frame-ancestors 'none'; ${REPORT_URI}`;

function reportOnlyCsp(production: boolean): string {
  return [
    "default-src 'self'",
    // React uses eval in development for richer error stacks.
    `script-src 'self' 'unsafe-inline'${production ? '' : " 'unsafe-eval'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    // Dev HMR talks to the same host over a websocket.
    `connect-src 'self'${production ? '' : ' ws: wss:'}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
    REPORT_URI,
  ].join('; ');
}

export function buildSecurityHeaders(
  options: {
    production?: boolean;
  } = {},
): HeaderRule[] {
  const production =
    options.production ?? process.env.NODE_ENV === 'production';

  const globalHeaders: HeaderRule['headers'] = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
    },
    { key: 'Content-Security-Policy', value: ENFORCED_CSP },
    {
      key: 'Content-Security-Policy-Report-Only',
      value: reportOnlyCsp(production),
    },
  ];

  // HSTS over plain HTTP is ignored by browsers, so it is safe to omit
  // outside production and avoids pinning a local dev host.
  if (production) {
    globalHeaders.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=63072000; includeSubDomains',
    });
  }

  return [
    { source: '/:path*', headers: globalHeaders },
    // The manage link carries a bearer token in the path; never send it to
    // any other origin through the Referer header.
    {
      source: '/b/:path*',
      headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
    },
  ];
}
