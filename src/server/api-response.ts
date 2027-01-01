/**
 * Response headers for API routes. Token/PII responses must never be stored by
 * browsers or intermediaries, and token-bearing routes should stay out of
 * search indexes.
 */
export function noStoreHeaders(
  options: { private?: boolean } = {},
): Record<string, string> {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (options.private) headers['X-Robots-Tag'] = 'noindex';
  return headers;
}
