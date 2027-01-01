/**
 * Session cookie name. Production uses the `__Host-` prefix so the browser
 * cannot be tricked into sending the cookie to a subdomain or over plain HTTP.
 */
export const SESSION_COOKIE =
  process.env.NODE_ENV === 'production'
    ? '__Host-slotly_session'
    : 'slotly_session';

export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
