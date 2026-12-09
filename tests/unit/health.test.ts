import { describe, expect, it } from 'vitest';
import { pingDatabase } from '../../src/server/health';

describe('pingDatabase', () => {
  it('returns the elapsed time of a successful round-trip', async () => {
    const latencyMs = await pingDatabase(async () => undefined);
    expect(typeof latencyMs).toBe('number');
    expect(latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('waits for the query before reporting success', async () => {
    let finished = false;
    await pingDatabase(async () => {
      await Promise.resolve();
      finished = true;
    });
    expect(finished).toBe(true);
  });

  it('propagates a failure so the route can answer 503', async () => {
    await expect(
      pingDatabase(async () => {
        throw new Error('database down');
      }),
    ).rejects.toThrow('database down');
  });
});
