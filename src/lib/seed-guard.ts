/**
 * Guards the destructive seed script.
 *
 * `prisma/seed.ts` deletes every row before inserting demo data. `DATABASE_URL`
 * in a developer's `.env` often points at a shared or production database, so
 * the script refuses to run unless the target is clearly disposable:
 *
 * - local databases (localhost / loopback) are allowed;
 * - remote databases require `SEED_ALLOW_DESTRUCTIVE=1`, which forces the
 *   operator to acknowledge the exact host they are about to wipe;
 * - `NODE_ENV=production` and deployed environments (`VERCEL`) are always
 *   refused.
 */

const LOCAL_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
  '0.0.0.0',
]);

export type SeedGuardDecision =
  | { allowed: true; target: string; message: string }
  | { allowed: false; target: string; message: string };

/** `host:port/database`, safe to print because credentials are dropped. */
export function describeDatabaseTarget(databaseUrl: string): string {
  try {
    const url = new URL(databaseUrl);
    const database = url.pathname.replace(/^\//, '') || '(default)';
    const port = url.port ? `:${url.port}` : '';
    return `${url.hostname}${port}/${database}`;
  } catch {
    return '(unparseable DATABASE_URL)';
  }
}

export function isLocalDatabaseUrl(databaseUrl: string): boolean {
  try {
    return LOCAL_HOSTS.has(new URL(databaseUrl).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isConfirmed(value: string | undefined): boolean {
  if (!value) return false;
  return ['1', 'true'].includes(value.trim().toLowerCase());
}

export function checkSeedTarget(input: {
  databaseUrl: string | undefined;
  nodeEnv?: string;
  allowDestructive?: string;
  deployed?: boolean;
}): SeedGuardDecision {
  if (!input.databaseUrl) {
    return {
      allowed: false,
      target: '(unset)',
      message: 'Refusing to seed: DATABASE_URL is not set.',
    };
  }

  const target = describeDatabaseTarget(input.databaseUrl);

  if (input.nodeEnv === 'production') {
    return {
      allowed: false,
      target,
      message: `Refusing to seed with NODE_ENV=production (target: ${target}).`,
    };
  }

  if (input.deployed) {
    return {
      allowed: false,
      target,
      message: `Refusing to seed in a deployed environment (target: ${target}).`,
    };
  }

  if (isLocalDatabaseUrl(input.databaseUrl)) {
    return {
      allowed: true,
      target,
      message: `Seeding local database ${target}. This deletes every row in it.`,
    };
  }

  if (!isConfirmed(input.allowDestructive)) {
    return {
      allowed: false,
      target,
      message: [
        `Refusing to seed remote database ${target}: this deletes every row.`,
        'Point DATABASE_URL at a disposable database, or re-run with',
        'SEED_ALLOW_DESTRUCTIVE=1 if you are sure.',
      ].join(' '),
    };
  }

  return {
    allowed: true,
    target,
    message: `Seeding remote database ${target} because SEED_ALLOW_DESTRUCTIVE is set.`,
  };
}
