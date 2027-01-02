# Slotly — Testing Strategy

**Principle: test the rules, not the rendering.** Most of this project's value is business logic, so most tests should target that logic directly.

This is a deliberate, small suite. No snapshot tests, no visual regression, no mutation testing, no 100% coverage target.

---

## 1. What we actually need

| Type | Need | Tool | Scope | Target count |
|---|---|---|---|---|
| **Unit** | **Must** | Vitest | Pure rules in `src/lib/` | 177 tests |
| **Integration** | **Must** | Vitest + test Postgres | Server functions, DB constraint, permissions, RLS, tenant isolation, provisioning | 48 tests |
| **End-to-end** | **Must (limited)** | Playwright | 2–4 critical user journeys | 4 tests |
| **Smoke** | **Nice, trivial** | script / Playwright | Deployed URL responds | 2 checks |
| **Performance** | **Manual only** | stopwatch / browser devtools | One latency measurement | 1 number in README |

Coverage target: **~80% on `src/lib/` only**. Do not chase a global percentage — UI code is allowed to be untested here.

---

## 2. Unit tests (`tests/unit/`)

Fast, no database, no network. These test the business rules from `REQUIREMENTS.md` section 3.

### `slots.test.ts`

1. Generates 15-minute candidates within a 09:00–17:00 weekly rule
2. Excludes slots where `duration + buffer` would pass closing time
3. Removes slots overlapping an existing booking, **including its buffer**
4. Removes slots overlapping a time-off window
5. Respects lead time (nothing before `now + 2h`)
6. Respects the 60-day advance window
7. **DST spring-forward:** skips nonexistent 02:00–03:00 local times
8. **DST fall-back:** repeated 01:00 doesn't produce duplicate instants
9. Converts UTC instants into the business IANA zone correctly
10. Unknown/invalid time zone falls back to the business zone
11. Service not assigned to the stylist produces no slots
12. "Any stylist" merges and de-duplicates slots

### `booking-rules.test.ts`

13. Cancel allowed above the 24h cutoff, rejected below it
14. Reschedule respects the same cutoff
15. `CONFIRMED → IN_PROGRESS / CANCELLED / COMPLETED / NO_SHOW` allowed; `IN_PROGRESS → COMPLETED / NO_SHOW` allowed
16. Terminal states cannot be reopened
17. Price is taken from `Service`, ignoring any client-supplied value
18. Status actions are time-guarded: start/complete unlock 15 minutes before the start, no-show only at/after it
19. Staff override cancellation/reschedule is allowed for active bookings before the start (even inside the customer 24h cutoff), and rejected after start or for non-active statuses

### `rate-limit.test.ts`

Window alignment, allow-then-block at the limit, reset on window rollover, `Retry-After` math, per-key isolation, clearing after a good login, and and client IP extraction: `x-real-ip` is ignored and the entry counted from the right in `x-forwarded-for` is trusted according to `TRUSTED_PROXY_HOPS`.

### `seed-guard.test.ts`

Local targets are allowed, remote targets require `SEED_ALLOW_DESTRUCTIVE=1`, `NODE_ENV=production` and deployed (`VERCEL`) environments are always refused, the printed target never contains credentials, and non-local seeding requires an explicit `SEED_STAFF_PASSWORD`.

### `tenant-provisioning.test.ts`

Provisioning input requires valid name/slug/IANA timezone/owner email; slugs and emails normalize; passwords enforce minimum length and bcrypt's 72-byte limit; CLI flag parsing and help work; generated passwords are unique URL-safe 24-character values; provisioning on local/remote non-demo targets is allowed, remote `--demo` requires `PROVISION_ALLOW_REMOTE_DEMO=1`, production/deployed demo is always refused, and guard messages never leak credentials.

### `security-headers.test.ts`

Baseline headers are present on every path, HSTS is production-only, `eval` is development-only, both CSPs report to `/api/csp-report`, and `/b/*` overrides the referrer policy so the manage token cannot leak.

### `error-report.test.ts`

Manage tokens are replaced with `[token]`, query strings are dropped, email addresses are redacted, control characters are collapsed, digests are preserved, and reports omit absent fields.

### `csp-report.test.ts`

Both the legacy `csp-report` body and the modern Reporting API batch are parsed, `document-uri` becomes a token-free path, `script-sample` is discarded, unknown payloads are ignored, and a batch is capped at five.

### `health.test.ts`

The probe returns elapsed milliseconds only after the query settles, and a failed query propagates so the route can answer 503; `health-route.test.ts` asserts the public route returns only minimal `{ok}` / 503 payloads with `no-store`.

### `ics.test.ts`

The calendar file starts and ends with `VCALENDAR`, writes UTC `DTSTART`/`DTEND`, marks cancelled bookings as `CANCELLED`, escapes commas/semicolons/newlines/backslashes, folds every line at 75 UTF-8 octets, and unfolds back to the original text.

### `email-outbox.test.ts`

Retry backoff widens (1m, 5m, 15m, 1h, 6h), caps at the final gap, never returns a negative delay, and rendered emails with no recipients are dropped before they reach the database.

Other unit suites cover auth/session/token/redirect helpers (`auth`, `server-auth`, `session-routes`, `login-route`, `redirect`, `api-response`), tenant-namespaced rate-limit keys (`rate-limit-keys`), schema bounds and tenant-id stripping (`schemas`), demo-credential/seed policies (`seed-credentials`, `login-page`), cron/health routes (`cron-route`, `health-route`), and email subject sanitization (`email`).

### Determinism

Pass `now` into the pure functions instead of calling `Date.now()` inside them. Use `vi.setSystemTime()` for DST and cutoff tests. Never rely on "today" in a test.

---

## 3. Integration tests (`tests/integration/`)

Use a **separate test database** (`TEST_DATABASE_URL`) — a local Postgres or a free Neon branch. Create the empty database first (for example `createdb slotly_test`), then point `TEST_DATABASE_URL` at it; the setup owns everything inside the `public` schema. The integration Vitest config runs a `globalSetup` that drops the `public` schema, reapplies every migration through the same guarded migrator Playwright uses, and then runs the suite, so no separate prepare command is needed. It uses `prisma db execute --url` rather than `prisma migrate deploy` because `.env` points at the production branch. A remote test target is still refused unless `SEED_ALLOW_DESTRUCTIVE=1` is set. No Testcontainers; that's unnecessary complexity here.

1. Valid staff credentials create a session; a wrong password is rejected
2. A signed session token round-trips with the expected role
3. Staff booking listing is scoped by role (stylist sees only their own)
4. A `STYLIST` cannot modify another stylist's booking (BR-10)
5. The owner can start and complete a booking
6. Status changes are rejected before the appointment starts (BR-13)
7. Creating a booking persists it and returns a manage token
8. "Any stylist" aggregates slots and assigns a free stylist (FR-11, BR-12)
9. **Two concurrent creates for the same slot → one success, one `409`** (BR-03, the most important test in the project)
10. A failed outbox delivery stays `PENDING` with backoff, is not retried early, then becomes `SENT`; exhausted attempts become `FAILED`; a drain can target one booking; claiming is fair across tenants
11. The calendar route returns a `text/calendar` attachment, marks a cancelled booking as `CANCELLED`, and returns `404` for an unknown token (FR-17)
12. Staff overrides: owner/stylist permissions, cancel/reschedule inside the 24h cutoff with audit fields and customer + staff outbox rows, conflict rejection, the started-booking guard, the unchanged customer cutoff, staff availability excluding the booking being moved, and a customer reschedule clearing the prior staff actor
13. Tenant isolation matrix: two businesses with the same customer email keep separate records/bookings; owners/stylists cannot read or mutate another tenant's catalog, staff, availability, time off, or bookings (404/403); token links cannot cross bookings; public `[slug]` routes expose only that tenant; booking rejects cross-tenant ids; outbox rows carry tenant attribution; public read/booking limits are per tenant; expired rate-limit buckets prune; fair outbox claiming and scoped drains work.
14. Tenant provisioning: a clean business + `OWNER` is created with a verifiable bcrypt password and zero catalogue/customer/booking rows; reruns are idempotent and do not rotate the password; `--demo` starter data creates only services/stylists/assignments/availability (no customers or bookings) and is not duplicated; `--reset-owner-password` rotates the hash and increments `sessionVersion`; conflicting slug metadata, reused emails, and invalid input fail without side effects.
15. Row-level security: the restricted `slotly_app` role is NOLOGIN/NOSUPERUSER/NOBYPASSRLS; every tenant-owned table has RLS enabled and forced with policies; unfiltered tenant-scoped queries only see the current tenant; cross-tenant inserts (including child rows) are rejected and cross-tenant updates/deletes affect zero rows; a `slotly_app` transaction with no context sees nothing; `withAdmin` bypass works explicitly; and transaction-local context does not leak between sequential transactions.

---

## 4. End-to-end tests (`tests/e2e/`)

Four journeys only. Anything beyond these is polish, not proof.

1. **Auth guard:** `/dashboard` redirects an unauthenticated visitor to `/login`
2. **Staff:** the demo owner signs in, sees the dashboard, and signs out
3. **Public booking + cancel:** pick service → stylist → date → slot → details → confirm → open manage link → cancel
4. **Reschedule:** book, open the manage link, pick a new time, confirm, then cancel

The suite runs against a **disposable database** (`E2E_DATABASE_URL`), not `.env`. `npm run test:e2e` resets its `public` schema, applies every migration, and reseeds through the normal seed script, so the seed guard applies: a remote database is refused unless `SEED_ALLOW_DESTRUCTIVE=1` is set. The managed server is `next dev` on port 3100; set `PLAYWRIGHT_BASE_URL` to use an already-running server instead.

The suite is serial (`workers: 1`) because each journey picks the first free slot and writes to the same database. Dates are computed as the next weekday in the business timezone, so the tests do not depend on the machine's clock or on weekends.

Use the seeded demo account and fixed seed data. Don't test every button.

---

## 5. Smoke test (after deploy)

A tiny script against the live URL with `BASE_URL` set:

- `GET /` → 200
- `GET /api/health` ? `{"ok":true}` (503 with `{"ok":false}` when the database is unreachable)
- `GET /api/public/fade-and-co/services` → 200 and at least one service
- `GET /book/fade-and-co` → 200

Run it with `BASE_URL=https://slotly-theta-seven.vercel.app/ npm run smoke`. It's a safety net, not a test suite.

---

## 6. Performance — one measurement, not a suite

Do **not** build an automated performance pipeline in phase 1.

- Seed a realistic dataset (e.g. a few hundred bookings).
- Measure the availability endpoint's p95 locally once (< 500 ms is the NFR).
- Write the number in the README.

Leave k6, load tests, and dashboards to the **DevOps capstone**, where they belong.

---

## 7. Scripts

```json
{
  "test": "vitest run tests/unit",
  "test:integration": "vitest run --config vitest.integration.config.mts",
  "test:e2e": "playwright test",
  "smoke": "node scripts/smoke.mjs"
}
```

CI runs the format check, typecheck, unit and integration tests, and the production build on pull requests. Playwright E2E stays local for now because it needs a disposable database and a browser.

---

## 8. Explicitly skipped (and why)

| Skipped | Why |
|---|---|
| Snapshot / visual regression | UI isn't the value here; screenshots would just churn |
| Component tests | Playwright covers the few flows that matter |
| Contract / OpenAPI tests | No external consumers yet |
| Mutation testing | Overkill for a portfolio project |
| Global coverage gate | Would push tests toward trivial UI code |
| k6 / automated perf | Belongs to the DevOps capstone |

---

## 9. Definition of done

- [x] Unit tests pass, covering every Must business rule (177 passing, including DST, business-zone day ranges, rate limiting/proxy trust, tenant-scoped keys, auth/session hardening, redirects, tenant-body stripping, seed guard/credentials, security headers, error-report scrubbing, health route/probe, calendar folding, outbox backoff, email subject sanitization, and staff override guards)
- [x] 48 integration tests pass, including concurrent booking, outbox retry/fairness, calendar route, staff overrides, tenant provisioning, Postgres RLS enforcement, and the tenant-isolation matrix
- [x] 4 Playwright journeys pass (auth guard, owner sign-in/out, booking + cancel, reschedule)
- [x] Smoke check passes on the live URL
- [x] One measured availability latency recorded in the README (29ms median locally, "Any stylist", 3 stylists)

If all of these are true, testing is done. More tests at this stage are scope creep.
