import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { checkSeedTarget } from '../../src/lib/seed-guard';

/**
 * Shared setup for disposable databases. `prisma migrate deploy` reads `.env`,
 * which in this project points at the production branch, so migrations are
 * applied one file at a time with an explicit `--url` instead.
 */

export const prismaCli = join(
  process.cwd(),
  'node_modules',
  'prisma',
  'build',
  'index.js',
);

export const tsxCli = join(
  process.cwd(),
  'node_modules',
  'tsx',
  'dist',
  'cli.mjs',
);

// Run the CLIs through Node instead of `npx`, which is a `.cmd` shim on Windows
// and cannot be spawned directly by `execFileSync` there.
export function runNode(
  script: string,
  args: string[],
  options: ExecFileSyncOptions = {},
): void {
  execFileSync(process.execPath, [script, ...args], {
    stdio: 'inherit',
    ...options,
  });
}

/**
 * Reads a disposable database URL from the environment and applies the same
 * destructive-target policy as the seed script. Exits with a clear message when
 * the variable is missing or the target is unsafe.
 */
export function requireSafeTarget(
  envVar: string,
  exampleUrl: string,
  label: string,
): string {
  const url = process.env[envVar];

  if (!url) {
    console.error(
      `${envVar} is required. Point it at a disposable database, for example ${exampleUrl}`,
    );
    process.exit(1);
  }

  const guard = checkSeedTarget({
    databaseUrl: url,
    nodeEnv: process.env.NODE_ENV,
    allowDestructive: process.env.SEED_ALLOW_DESTRUCTIVE,
    deployed: Boolean(process.env.VERCEL),
  });

  if (!guard.allowed) {
    console.error(guard.message);
    process.exit(1);
  }

  console.warn(`${label} ${guard.message}`);
  return url;
}

/** Drops the public schema, recreates it, and applies every migration. */
export function resetAndMigrate(databaseUrl: string): void {
  runNode(prismaCli, ['db', 'execute', '--url', databaseUrl, '--stdin'], {
    input: 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;',
    stdio: ['pipe', 'ignore', 'inherit'],
  });

  const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
  const migrations = readdirSync(migrationsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const name of migrations) {
    const file = join(migrationsDir, name, 'migration.sql');
    if (!existsSync(file)) continue;
    runNode(
      prismaCli,
      ['db', 'execute', '--url', databaseUrl, '--file', file],
      {
        stdio: ['ignore', 'ignore', 'inherit'],
      },
    );
  }
}
