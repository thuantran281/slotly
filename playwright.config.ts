import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3100";
const databaseUrl = process.env.E2E_DATABASE_URL;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const manageServer = !process.env.PLAYWRIGHT_BASE_URL;

if (manageServer && !databaseUrl) {
  throw new Error(
    "Set E2E_DATABASE_URL to a disposable database, or set PLAYWRIGHT_BASE_URL to an already-running server.",
  );
}

export default defineConfig({
  testDir: "./tests/e2e",
  // Next dev compiles routes on first hit, so allow for that.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // The booking journeys write to the same database and pick the first free
  // slot, so they must not race each other.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        // Offline machines can point at an already-installed browser instead
        // of downloading the exact build Playwright expects.
        ...(executablePath
          ? { launchOptions: { executablePath } }
          : {}),
      },
    },
  ],
  webServer: manageServer
    ? {
        command: "npm run e2e:serve",
        url: baseURL,
        // Always prepare and start a fresh server so the database is seeded
        // and the rate-limit counters are empty for every run.
        reuseExistingServer: false,
        timeout: 180_000,
        env: {
          E2E_DATABASE_URL: databaseUrl!,
          DATABASE_URL: databaseUrl!,
          // Keep tests from sending real email or forwarding test errors.
          RESEND_API_KEY: "",
          ERROR_WEBHOOK_URL: "",
        },
      }
    : undefined,
});
