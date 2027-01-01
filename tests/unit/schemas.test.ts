import { describe, expect, it } from 'vitest';
import {
  availabilityQuerySchema,
  createBookingSchema,
  serviceInputSchema,
  stylistInputSchema,
  stylistServicesSchema,
} from '../../src/lib/schemas';
import {
  MAX_AVAILABILITY_RANGE_DAYS,
  MAX_AVAILABILITY_RANGE_MS,
} from '../../src/lib/availability-window';

describe('availabilityQuerySchema range bounds', () => {
  const base = {
    stylistId: 'stylist-1',
    serviceId: 'service-1',
  };

  it('accepts a range inside the maximum window', () => {
    const from = new Date('2027-01-01T00:00:00.000Z');
    const to = new Date(from.getTime() + MAX_AVAILABILITY_RANGE_MS);
    const parsed = availabilityQuerySchema.safeParse({
      ...base,
      from: from.toISOString(),
      to: to.toISOString(),
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects ranges beyond the maximum window', () => {
    const from = new Date('2027-01-01T00:00:00.000Z');
    const to = new Date(
      from.getTime() + (MAX_AVAILABILITY_RANGE_DAYS + 1) * 24 * 60 * 60_000,
    );
    const parsed = availabilityQuerySchema.safeParse({
      ...base,
      from: from.toISOString(),
      to: to.toISOString(),
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0]?.message).toContain('too large');
    }
  });

  it('rejects an empty or inverted range', () => {
    const at = '2027-01-01T00:00:00.000Z';
    expect(
      availabilityQuerySchema.safeParse({ ...base, from: at, to: at }).success,
    ).toBe(false);
    expect(
      availabilityQuerySchema.safeParse({
        ...base,
        from: '2027-01-02T00:00:00.000Z',
        to: at,
      }).success,
    ).toBe(false);
  });
});

describe('tenant ids are never accepted from request bodies', () => {
  it('strips businessId from owner CRUD payloads', () => {
    const service = serviceInputSchema.parse({
      name: 'Haircut',
      durationMin: 30,
      bufferAfterMin: 10,
      priceCents: 3500,
      businessId: 'other-tenant',
    });
    expect(service).not.toHaveProperty('businessId');

    const stylist = stylistInputSchema.parse({
      name: 'Maya',
      color: '#e11d48',
      businessId: 'other-tenant',
    });
    expect(stylist).not.toHaveProperty('businessId');

    const assignments = stylistServicesSchema.parse({
      serviceIds: ['s1'],
      businessId: 'other-tenant',
    });
    expect(assignments).not.toHaveProperty('businessId');

    const booking = createBookingSchema.parse({
      stylistId: 'any',
      serviceId: 's1',
      startsAt: '2027-01-04T10:00:00.000Z',
      customer: { name: 'Customer', email: 'c@example.com' },
      businessId: 'other-tenant',
    });
    expect(booking).not.toHaveProperty('businessId');
  });
});
