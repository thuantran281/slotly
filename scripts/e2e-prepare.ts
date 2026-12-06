import {
  requireSafeTarget,
  resetAndMigrate,
  runNode,
  tsxCli,
} from "./lib/database-prepare";

/**
 * Prepares a disposable database for Playwright: reset the schema, apply every
 * migration, and seed demo data.
 *
 * The seed guard runs first, which means a remote database is refused unless
 * `SEED_ALLOW_DESTRUCTIVE=1` is set for this command.
 */

const url = requireSafeTarget(
  "E2E_DATABASE_URL",
  "postgresql://postgres@localhost:5432/slotly_e2e",
  "E2E",
);

resetAndMigrate(url);

// Reuse the application's seed so the guard and demo data stay in one place.
runNode(tsxCli, ["prisma/seed.ts"], {
  env: { ...process.env, DATABASE_URL: url },
});
