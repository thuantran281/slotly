import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pingDatabase } from '@/server/health';
import { reportError } from '@/server/report-error';
import { GET as healthGET } from '../../src/app/api/health/route';

vi.mock('@/server/health', () => ({ pingDatabase: vi.fn() }));
vi.mock('@/server/report-error', () => ({ reportError: vi.fn() }));

const mockedPing = vi.mocked(pingDatabase);
const mockedReport = vi.mocked(reportError);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('GET /api/health', () => {
  it('returns only a minimal ok payload with no-store', async () => {
    mockedPing.mockResolvedValue(0);

    const response = await healthGET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns 503 with only a minimal payload and reports the failure', async () => {
    mockedPing.mockRejectedValue(new Error('database down'));

    const response = await healthGET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockedReport).toHaveBeenCalledTimes(1);
  });
});
