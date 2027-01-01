import { describe, expect, it, vi, afterEach } from 'vitest';
import { apiErrorResponse, isApiError } from '../../src/server/api-error';

function context() {
  return {
    source: 'public-bookings:create',
    method: 'POST',
    path: '/api/public/[slug]/bookings',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isApiError', () => {
  it('accepts errors that carry a client-safe status', () => {
    expect(isApiError({ status: 404, message: 'Booking not found' })).toBe(
      true,
    );
    expect(
      isApiError({ status: 409, message: 'Slot no longer available' }),
    ).toBe(true);
  });

  it('rejects errors without a usable status or message', () => {
    expect(isApiError(new Error('boom'))).toBe(false);
    expect(isApiError('nope')).toBe(false);
    expect(isApiError(null)).toBe(false);
  });
});

describe('apiErrorResponse', () => {
  it('returns the handled error status and message', async () => {
    const response = apiErrorResponse(
      { status: 409, message: 'Slot no longer available' },
      context(),
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: 'Slot no longer available',
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
  });

  it('returns a 500 with a generic body for unexpected errors', async () => {
    const consoleSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    const response = apiErrorResponse(
      new Error('database exploded'),
      context(),
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: 'Internal server error' });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(consoleSpy).toHaveBeenCalled();
  });
});
