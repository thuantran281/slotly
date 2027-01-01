import { describe, expect, it } from 'vitest';
import {
  publicBookingEmailKey,
  publicBookingIpChecks,
  publicReadLimitKey,
} from '../../src/lib/rate-limit-keys';

describe('tenant-namespaced rate-limit keys', () => {
  it('separates public read limits per tenant and caller', () => {
    expect(publicReadLimitKey('salon-a', '203.0.113.9')).not.toBe(
      publicReadLimitKey('salon-b', '203.0.113.9'),
    );
    expect(publicReadLimitKey('salon-a', '203.0.113.9')).not.toBe(
      publicReadLimitKey('salon-a', '198.51.100.1'),
    );
  });

  it('namespaces booking IP and tenant burst checks per tenant', () => {
    const a = publicBookingIpChecks('salon-a', '203.0.113.9');
    const b = publicBookingIpChecks('salon-b', '203.0.113.9');

    expect(a.map((check) => check.key)).toEqual([
      'booking:salon-a:ip:203.0.113.9',
      'booking:salon-a:ip-day:203.0.113.9',
      'booking:salon-a:tenant:hour',
    ]);
    expect(a[2].key).not.toBe(b[2].key);
    expect(a[2].rule.limit).toBeGreaterThan(0);
  });

  it('namespaces the per-recipient booking check per tenant', () => {
    expect(publicBookingEmailKey('salon-a', 'customer@example.com')).toBe(
      'booking:salon-a:email:customer@example.com',
    );
    expect(publicBookingEmailKey('salon-a', 'customer@example.com')).not.toBe(
      publicBookingEmailKey('salon-b', 'customer@example.com'),
    );
  });
});
