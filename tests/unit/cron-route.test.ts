import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processEmailOutbox, pruneSentEmails } from '@/server/email-outbox';
import { pruneExpiredRateLimitBuckets } from '@/server/rate-limit';
import { GET as cronGET } from '../../src/app/api/cron/email-outbox/route';

vi.mock('@/server/email-outbox', () => ({
  processEmailOutbox: vi.fn(),
  pruneSentEmails: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  pruneExpiredRateLimitBuckets: vi.fn(),
}));
vi.mock('@/server/report-error', () => ({ reportError: vi.fn() }));

const mockedProcess = vi.mocked(processEmailOutbox);
const mockedPruneSent = vi.mocked(pruneSentEmails);
const mockedPruneRate = vi.mocked(pruneExpiredRateLimitBuckets);

const previousSecret = process.env.CRON_SECRET;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.CRON_SECRET = 'cron-secret-value';
  mockedProcess.mockResolvedValue({ sent: 0, retried: 0, failed: 0 });
  mockedPruneSent.mockResolvedValue(0);
  mockedPruneRate.mockResolvedValue(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
  if (previousSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = previousSecret;
});

describe('GET /api/cron/email-outbox', () => {
  it('rejects missing or wrong bearer secrets with 401 and no-store', async () => {
    const missing = await cronGET(
      new Request('http://localhost/api/cron/email-outbox'),
    );
    expect(missing.status).toBe(401);
    expect(missing.headers.get('cache-control')).toBe('no-store');

    const wrong = await cronGET(
      new Request('http://localhost/api/cron/email-outbox', {
        headers: { authorization: 'Bearer wrong-secret-value' },
      }),
    );
    expect(wrong.status).toBe(401);
    expect(mockedProcess).not.toHaveBeenCalled();
  });

  it('runs the outbox and pruning when the bearer secret matches', async () => {
    const response = await cronGET(
      new Request('http://localhost/api/cron/email-outbox', {
        headers: { authorization: 'Bearer cron-secret-value' },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sent: 0,
      retried: 0,
      failed: 0,
      pruned: 0,
      rateLimitsPruned: 0,
    });
    expect(mockedProcess).toHaveBeenCalledWith({ limit: 50 });
    expect(mockedPruneSent).toHaveBeenCalledTimes(1);
    expect(mockedPruneRate).toHaveBeenCalledTimes(1);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('closes the endpoint in production when CRON_SECRET is missing', async () => {
    delete process.env.CRON_SECRET;
    vi.stubEnv('NODE_ENV', 'production');

    const response = await cronGET(
      new Request('http://localhost/api/cron/email-outbox'),
    );

    expect(response.status).toBe(503);
    expect(mockedProcess).not.toHaveBeenCalled();
  });
});
