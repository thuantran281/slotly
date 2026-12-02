import { execFileSync, type ExecFileSyncOptions } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { checkSeedTarget } from "../src/lib/seed-guard";

/**
 * Prepares a disposable database for Playwright: reset the schema, apply every
 * migration, and seed demo data.
 *
 * `prisma migrate deploy` reads `.env`, which in this project points at the
 * production branch, so the URL is passed explicitly to `prisma db execute`
 * instead. The seed guard still runs first, which means a remote database is
 * refused unless `SEED_ALLOW_DESTRUCTIVE=1` is set for this command.
 */

const url = process.env.E2E_DATABASE_URL;

if (!url) {
  console.error(
    "E2E_DATABASE_URL is required. Point it at a disposable database, for example postgresql://postgres@localhost:5432/slotly_e2e",
  );
  process.exit(1);
}

const guard = checkSeedTarget({
  databaseUrl: url,
  nodeEnv: process.env.NODE_ENV,
  allowDestructive: process.env.SEED_ALLOW_DESTRUCTIVE,
});

if (!guard.allowed) {
  console.error(guard.message);
  process.exit(1);
}

console.warn(`E2E ${guard.message}`);

// Run the CLIs through Node instead of `npx`, which is a `.cmd` shim on
// Windows and cannot be spawned directly by `execFileSync` there.
const prismaCli = join(process.cwd(), "node_modules", "prisma", "build", "index.js");
const tsxCli = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");

function runNode(
  script: string,
  args: string[],
  options: ExecFileSyncOptions = {},
): void {
  execFileSync(process.execPath, [script, ...args], {
    stdio: "inherit",
    ...options,
  });
}

// Start from an empty schema so repeated runs do not collide with old tables.
runNode(prismaCli, ["db", "execute", "--url", url, "--stdin"], {
  input: "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;",
  stdio: ["pipe", "ignore", "inherit"],
});

const migrationsDir = join(process.cwd(), "prisma", "migrations");
const migrations = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

for (const name of migrations) {
  const file = join(migrationsDir, name, "migration.sql");
  if (!existsSync(file)) continue;
  runNode(prismaCli, ["db", "execute", "--url", url, "--file", file], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}

// Reuse the application's seed so the guard and demo data stay in one place.
runNode(tsxCli, ["prisma/seed.ts"], {
  env: { ...process.env, DATABASE_URL: url },
});
