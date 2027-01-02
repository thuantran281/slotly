import { withAdmin } from '@/lib/db';

/**
 * Round-trips the database with a bounded query.
 *
 * The interactive transaction bounds the query itself (`timeout`), so a slow
 * or lock-blocked database cannot hold the health check open. An unreachable
 * host is bounded separately by the driver's connect timeout (about 5s), which
 * is still far below a serverless function limit. `SELECT 1` touches no
 * application tables, but it does confirm the role used by app transactions
 * exists and is reachable.
 *
 * `run` is injectable so the success/failure contract is unit-testable without
 * a database.
 */
export async function pingDatabase(
  run: () => Promise<unknown> = () =>
    withAdmin(
      async (tx) => {
        await tx.$queryRaw`SELECT 1`;
      },
      { maxWait: 1_000, timeout: 2_000 },
    ),
): Promise<number> {
  const startedAt = Date.now();
  await run();
  return Date.now() - startedAt;
}
