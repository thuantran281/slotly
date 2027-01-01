import type { RateLimitRule } from './rate-limit';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Public unauthenticated reads: generous for one booking session, hostile to scraping. */
export const PUBLIC_READ_LIMIT = 120;
export const PUBLIC_READ_WINDOW_MS = MINUTE_MS;

/** Public booking creation limits, all namespaced by tenant. */
export const PUBLIC_BOOKING_IP_HOURLY_LIMIT = 10;
export const PUBLIC_BOOKING_IP_DAILY_LIMIT = 30;
export const PUBLIC_BOOKING_EMAIL_HOURLY_LIMIT = 5;
export const PUBLIC_BOOKING_TENANT_HOURLY_LIMIT = 120;

export function publicReadLimitKey(businessId: string, ip: string): string {
  return `public:${businessId}:ip:${ip}`;
}

export function publicBookingIpChecks(
  businessId: string,
  ip: string,
): Array<{ key: string; rule: RateLimitRule }> {
  return [
    {
      key: `booking:${businessId}:ip:${ip}`,
      rule: { limit: PUBLIC_BOOKING_IP_HOURLY_LIMIT, windowMs: HOUR_MS },
    },
    {
      key: `booking:${businessId}:ip-day:${ip}`,
      rule: { limit: PUBLIC_BOOKING_IP_DAILY_LIMIT, windowMs: DAY_MS },
    },
    {
      key: `booking:${businessId}:tenant:hour`,
      rule: {
        limit: PUBLIC_BOOKING_TENANT_HOURLY_LIMIT,
        windowMs: HOUR_MS,
      },
    },
  ];
}

export function publicBookingEmailKey(businessId: string, email: string) {
  return `booking:${businessId}:email:${email}`;
}
