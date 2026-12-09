import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, getJson, toErrorMessage } from '../../src/lib/api-error';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('toErrorMessage', () => {
  it('returns the ApiError message', () => {
    expect(
      toErrorMessage(new ApiError('Slot no longer available', 409), 'Fallback'),
    ).toBe('Slot no longer available');
  });

  it('falls back for unknown errors', () => {
    expect(toErrorMessage('boom', 'Fallback')).toBe('Fallback');
  });
});

describe('getJson', () => {
  it('returns the parsed body when the response is ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ bookings: [] })),
    );

    await expect(
      getJson<{ bookings: unknown[] }>('/api/staff/bookings'),
    ).resolves.toEqual({
      bookings: [],
    });
  });

  it('throws an ApiError with the server message and status on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ error: 'Slot no longer available' }, 409),
      ),
    );

    await expect(getJson('/api/staff/bookings')).rejects.toMatchObject({
      status: 409,
      message: 'Slot no longer available',
    });
  });

  it('uses the fallback message when the server sends none', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({}, 500)),
    );

    await expect(getJson('/api/x')).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof ApiError && error.message === 'Request failed',
    );
  });
});
