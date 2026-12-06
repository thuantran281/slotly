import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  requireSafeTarget,
  resetAndMigrate,
} from "../../scripts/lib/database-prepare";

/**
 * Rebuilds the integration-test schema before the suite runs, so a fresh
 * checkout only needs `TEST_DATABASE_URL` in `.env`. Shell values win over the
 * file, and the destructive-target guard still applies.
 */
export default function setup(): void {
  const envPath = fileURLToPath(new URL("../../.env", import.meta.url));
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }

  const url = requireSafeTarget(
    "TEST_DATABASE_URL",
    "postgresql://postgres@localhost:5432/slotly_test",
    "Integration",
  );

  resetAndMigrate(url);
}
