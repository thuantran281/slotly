/**
 * Validates the post-login redirect target.
 *
 * Only same-origin relative paths are safe: protocol-relative (`//evil.com`),
 * absolute URLs, backslashes (browsers treat `\` like `/` in some contexts),
 * and control characters all fall back to the dashboard.
 */
export function safeNextPath(value: string | null | undefined): string {
  if (!value) return '/dashboard';
  const trimmed = value.trim();
  if (!trimmed.startsWith('/')) return '/dashboard';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/dashboard';
  }
  if (/[\u0000-\u001F\u007F\\]/.test(trimmed)) return '/dashboard';
  return trimmed;
}
