/**
 * Session-signing secret policy.
 *
 * A short or empty secret makes HS256 tokens guessable, so both the auth
 * helpers and the startup check refuse it. 32 characters is the minimum
 * length; operators should generate at least 32 random bytes (43+ base64url
 * characters) in production.
 */
export const MIN_SESSION_SECRET_LENGTH = 32;

export function validateSessionSecret(
  value: string | undefined,
): string | null {
  if (!value) return 'SESSION_SECRET is not set';
  if (value.length < MIN_SESSION_SECRET_LENGTH) {
    return `SESSION_SECRET must be at least ${MIN_SESSION_SECRET_LENGTH} characters`;
  }
  return null;
}

export function sessionSecretKey(): Uint8Array {
  const value = process.env.SESSION_SECRET;
  const problem = validateSessionSecret(value);
  if (problem) throw new Error(problem);
  return new TextEncoder().encode(value);
}
