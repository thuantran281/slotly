# Slotly

A booking app for a small salon: **3 stylists, 5 services**, public self-service booking, and a staff dashboard.

> Purpose: a portfolio project with real application logic — availability math, time zones, concurrency, token links, permissions — without taking on infrastructure-heavy work.

## Status

- [x] Specification written
- [x] Project scaffolded — slot engine, Prisma schema, seed, health endpoint
- [x] Neon database connected and migrated
- [x] Public read APIs (services, stylists, availability)
- [x] Public booking creation API with DB overlap protection
- [x] Unit tests (177) + 48 integration tests (including concurrency, outbox fairness, rate limits, Postgres RLS, tenant isolation, and tenant provisioning)
- [x] Playwright E2E (4 journeys) against a disposable database
- [x] Public booking UI (`/book/[slug]`)
- [x] Manage booking flow (`/b/[token]`, cancel/reschedule with 24h cutoff)
- [x] Staff auth/dashboard (session login, protected `/dashboard`, role-filtered bookings)
- [x] Start / complete / no-show bookings, time-guarded so future appointments can't be actioned
- [x] Staff/owner override: cancel or move upcoming bookings from the dashboard, even inside the customer 24h cutoff, with audit fields and customer/staff emails
- [x] Week calendar dashboard view (FR-12) with a bookings-this-week count (FR-18)
- [x] "Any stylist" option in the booking flow (FR-11)
- [x] "Add to calendar" `.ics` download for customers (FR-17)
- [x] Confirmation email integration (Resend) with a durable outbox and retry
- [x] Empty, loading, and error states across public and staff pages
- [x] Screenshots and architecture notes in the README
- [x] MVP deployed
- [x] CI (format, typecheck, unit + integration tests, build) and dependency review
- [x] Multi-tenant foundation: tenant-scoped customers/outbox, isolation test matrix, session revocation, and request hardening
- [x] Tenant provisioning CLI + runbook: idempotent `Business` + first `OWNER`, one-time generated password, guarded starter catalogue, and remote/demo safety checks

**Live demo:** https://slotly-theta-seven.vercel.app/

> The demo database is seeded with fake data. The login page no longer exposes demo credentials: local seeding uses the documented local default password, while non-local seeding requires `SEED_STAFF_PASSWORD`, and deployed/production targets are refused by the seed guard.

## Screenshots

Public booking flow, including the "Any stylist" option and the assigned stylist on the confirmation:

![Booking flow with Any stylist selected](docs/screenshots/booking-any-stylist.png)

![Booking confirmation naming the assigned stylist](docs/screenshots/booking-confirmed.png)

Staff week calendar with status actions, including an appointment underway and one starting soon:

![Staff week dashboard with live status actions](docs/screenshots/dashboard-week.png)

Failure states are explicit rather than raw errors:

![Branded 404 page for unknown routes](docs/screenshots/404-not-found.png)

![Friendly invalid manage link state](docs/screenshots/manage-link-invalid.png)

## Architecture

- `src/app` — App Router pages and route handlers; server components for reads, thin client components for interactive flows.
- `src/lib` — pure, framework-free helpers: slot engine, time zones / day ranges, rate limits, auth/JWT utilities, iCalendar rendering.
- `src/server` — Prisma access, the notification outbox, email delivery, error monitoring/reporting.
- `src/components` — shared UI primitives (loading, empty, error states).
- Data safety — bookings are inserted inside a transaction guarded by a Postgres exclusion constraint (`no_overlap`) with a `409` mapping for conflicts.
- Notifications — each booking change writes rendered emails to an `EmailOutbox` row in the same transaction; route handlers deliver them after the response, and the dashboard drain plus daily cron retry failures with backoff.

## Quick facts

| | |
|---|---|
| Domain | Appointment booking (multi-tenant-ready schema) |
| Users | Customer (no account), Stylist, Owner |
| Stack | Next.js + TypeScript, Postgres, Prisma, Tailwind, Vercel |
| Hard parts | Slot generation, DST / time zones, double-booking prevention, token links, tenant isolation |
| Performance | Availability API: 29ms median locally (10 runs, "Any stylist", 3 stylists; 46ms worst) |
| Out of scope | Payments, self-serve tenant signup, SMS, recurring bookings |

## Docs

- [Requirements](docs/REQUIREMENTS.md) — the agreed scope, priorities, and anti-scope-creep rules
- [Spec](docs/SPEC.md) — roles, flows, data model, slot algorithm, API, screens
- [Testing](docs/TESTING.md) — what to test, what to skip, and why
- [Roadmap](docs/ROADMAP.md) — 6-week plan and progress tracker
- [Decision log](docs/DECISIONS.md) — durable build/operational choices
- [Interview notes](docs/INTERVIEW-NOTES.md) — talking points and demo script
- [DevOps capstone](docs/DEVOPS-CAPSTONE.md) — optional extension on top of this app
- [Tenant provisioning runbook](docs/TENANT-PROVISIONING.md) — operator CLI for creating a clean salon and handing over access

## Known limitations / future work

- **Notifications are best-effort once, then retried.** Bookings and their outbox rows commit together, and failures are retried with backoff, but delivery is at-least-once: a crash mid-send can duplicate a message. Customers and staff still cannot opt out of notifications.
- **The dashboard manages bookings, not the catalogue.** Staff can start, complete, no-show, cancel, or reschedule upcoming bookings from the dashboard; services, stylists, weekly availability, and time off each have their own page, and booking notes are read-only in the dashboard. Customer token links still enforce the 24h cutoff.
- **`PENDING` is reserved.** It exists in the `BookingStatus` enum for a future approval flow, but no code path creates it today.
- **Not built:** notification preferences, analytics, deployment automation beyond Vercel's Git integration, and more Playwright journeys. The four E2E journeys cover auth, book/cancel, and reschedule; new rules are covered by unit and integration tests instead.
- **Tenants are operator-provisioned.** The schema and server queries are tenant-scoped (customers unique per business, outbox rows attributed to a business, fair per-tenant outbox claiming), Postgres RLS enforces the same boundary as a second layer through transaction-local tenant context, isolation tests cover two businesses, and `npm run provision` creates a clean tenant plus first owner via the [provisioning runbook](docs/TENANT-PROVISIONING.md). There is still no self-serve signup, tenant-switching dashboard, or provisioning console; custom domains/embeds and API keys are later backlog items.

## How to track progress

1. Check `docs/REQUIREMENTS.md` before adding any feature; new ideas go to its parking lot.
2. Work top to bottom through `docs/ROADMAP.md` and tick the boxes as you go.
3. Add one row to the progress log at the bottom of the roadmap each week.
4. Keep the **Status** checklist above current.

## Local development

```bash
npm install
cp .env.example .env   # fill Neon DATABASE_URL and DATABASE_URL_UNPOOLED
npx prisma migrate deploy
npx prisma db seed     # remote DBs need SEED_ALLOW_DESTRUCTIVE=1 (see below)
npm run dev
```

The seed script deletes every row. It runs unattended against `localhost`, but for any remote database it refuses unless `SEED_ALLOW_DESTRUCTIVE=1` is set for that command. It always refuses `NODE_ENV=production` and deployed environments (`VERCEL`), and it prints the host and database it is about to wipe so you can catch a wrong target. Local demo accounts use the documented `password123` default; non-local seeding requires `SEED_STAFF_PASSWORD` (at least 8 characters) so demo credentials never land in a shared environment.

### Tenant provisioning

Real salons are created with the separate, non-destructive provisioning CLI — not the demo seed:

```bash
npm run provision -- --name "Studio North" --slug studio-north --timezone America/Toronto --owner-email owner@studionorth.com --owner-name "Morgan Lee"
```

It idempotently creates the `Business` and first `OWNER`, prints a generated 24-character password once unless `PROVISION_OWNER_PASSWORD` is supplied, and never creates customers or bookings. Re-runs make no changes; conflicting metadata or reused emails are refused. `--demo` adds only a starter catalogue (services, stylists, weekly hours) for a new tenant, requiring `PROVISION_ALLOW_REMOTE_DEMO=1` on a remote database and always refused in production/deployed environments. `--reset-owner-password` rotates the owner's password and revokes existing sessions. See the [tenant provisioning runbook](docs/TENANT-PROVISIONING.md) for the full operator workflow and handover checklist.

### Email configuration

Booking confirmations and staff notifications are sent with Resend. Add these to `.env` locally and to the Vercel project:

```text
RESEND_API_KEY=re_...
BOOKING_FROM_EMAIL=bookings@yourdomain.com
SITE_URL=https://slotly-theta-seven.vercel.app
CRON_SECRET=replace-with-a-long-random-secret
```

`BOOKING_FROM_EMAIL` should be the bare sender address only. The app adds the `Slotly` display name when sending. Use `onboarding@resend.dev` while testing without a verified domain.

`SITE_URL` is server-only; do not add a `NEXT_PUBLIC_` prefix because this value is only needed for emailed links.

Each new booking emails the customer a confirmation with the manage link and emails the business owner plus the assigned stylist (deduped) a summary with the customer's contact details and notes. Cancelling emails the customer a cancellation receipt and links back to the public booking page; rescheduling emails the new time and keeps the manage link. The owner and assigned stylist also receive a short notice whenever a customer cancels or reschedules. Staff can also cancel or reschedule upcoming bookings from the dashboard; that override works inside the customer 24h cutoff but not after the appointment has started, re-checks the target slot, records audit fields, and sends the same customer and staff notices. The customer's manage page and confirmation both offer an `.ics` download so the appointment can be added to a calendar.

If email is not configured, local development logs both messages instead. Production reports a configuration error; the booking still succeeds and the outbox keeps the message for when email is fixed.

### Email outbox and retries

Every notification is rendered and written to `EmailOutbox` inside the same transaction as the booking change. Rows are attributed to the booking's business and claimed fairly across tenants (round-robin per business with `FOR UPDATE SKIP LOCKED`), so one salon's backlog cannot starve another's confirmations. After the response is sent, the route handler uses Next.js `after()` to try to deliver the affected booking's emails, so the customer normally receives the confirmation immediately without the booking request waiting on Resend. If Resend fails, the row goes back to `PENDING` with `attempts` incremented and a widening retry gap (1m, 5m, 15m, 1h, 6h) up to six attempts, then `FAILED` for inspection. The error is reported with the booking id and business id but never the recipient address or manage token.

Retries happen in three places:

- after the response for each booking, cancel, or reschedule (for that booking);
- after the response whenever the staff dashboard refreshes, as an opportunistic drain of up to 5 due rows;
- on the daily Vercel Cron call to `/api/cron/email-outbox`, which retries up to 50 due rows and prunes sent mail older than 30 days.

`CRON_SECRET` must match the value Vercel uses. Vercel sends it as `Authorization: Bearer <secret>`; without a configured secret the route is closed in production. Vercel Hobby only allows one cron run per day, which is why the post-response kicks exist; a busy deployment can raise cron frequency on Pro or replace it with a dedicated poller. Claiming uses `FOR UPDATE SKIP LOCKED`, so overlapping workers do not send the same row concurrently. Delivery is at-least-once, not exactly-once.

### Error monitoring

Server errors are logged as one JSON line. To also receive them in a chat channel, set a webhook:

```text
ERROR_WEBHOOK_URL=https://hooks.slack.com/services/...
```

The payload works for Slack and Discord (`text` and `content` carry the same summary). Any other endpoint receives the full JSON report. Reports never include manage tokens, email addresses, or request bodies, so a webhook is safe to share with a team channel.

If `ERROR_WEBHOOK_URL` is unset, reports stay in the Vercel function log. Moving to a dedicated provider such as Sentry later only requires changing `src/server/report-error.ts`.

### Health check

`GET /api/health` runs `SELECT 1` against Postgres and returns `200` with only `{"ok":true}`. If the database is unreachable it returns `503` with `{"ok":false}` and no error details, database status, or latency. Point an uptime monitor at it; `Cache-Control: no-store` keeps caches out of the way, and repeated failures are reported to the webhook at most once every five minutes per instance.

### Sessions, tenant scoping, and rate limits

- **Sessions:** staff JWTs are pinned to `HS256` and signed with `SESSION_SECRET` (minimum 32 characters; production/Vercel startup fails fast when it is missing or short). Tokens carry `sessionVersion`, and every session read revalidates the staff row, role, business, stylist link, and version from the database. Logout increments `sessionVersion` so copied tokens stop working. Production uses the `__Host-slotly_session` cookie with `HttpOnly`, `SameSite=Lax`, `Secure`, and `Path=/`. Unknown login emails still spend a bcrypt compare against a dummy hash.
- **Tenant context:** server data access resolves `businessId` through `src/server/tenant.ts` from the signed session or public URL slug; request bodies never supply tenant ids. Staff and public routes validate that referenced services, stylists, time off, and bookings belong to that tenant. Public read/booking rate limits are namespaced per tenant, with a per-tenant hourly booking cap; expired buckets are pruned by the cron route.
- **Row-level security:** `src/lib/db.ts` exports only `withTenant(businessId, ...)` and `withAdmin(...)`, not the raw Prisma client. Every interactive transaction runs `SET LOCAL ROLE slotly_app` (a NOLOGIN, NOSUPERUSER, NOBYPASSRLS role) and sets `app.business_id` or `app.bypass_rls` with `set_config(..., true)`; policies on all tenant-owned tables filter reads and validate writes against that context. Because both settings are transaction-local, connection pooling — including Neon's transaction pooler and serverless instances — cannot leak one request's tenant context to the next. Intentional system paths (login by email, slug/token lookup, outbox worker, rate limits, health) use `withAdmin`; `RateLimitBucket` is global and outside tenant RLS.
- **Rate-limit identity and fail-open behavior:** `TRUSTED_PROXY_HOPS` controls which `x-forwarded-for` entry is trusted, counted from the right (defaults to 1 on Vercel and 0 elsewhere). `x-real-ip` is ignored, and spoofed leftmost values cannot reset limits. If the rate-limit store fails, requests fail open for availability and the error is reported to the error webhook; on non-Vercel hosts without trusted proxy configuration all callers share the `unknown` fallback bucket.
- **Response caching:** sensitive API responses return `Cache-Control: no-store`, and token/PII responses also send `X-Robots-Tag: noindex`. API errors share the same cache policy.

## Scripts

```bash
npm run typecheck        # TypeScript
npm test                 # Unit tests (tests/unit)
npm run test:integration # Resets TEST_DATABASE_URL, then runs 48 integration tests
npm run provision -- --help # Tenant provisioning CLI (see docs/TENANT-PROVISIONING.md)
npm run test:e2e         # Playwright journeys; requires E2E_DATABASE_URL
npm run build            # Production build
npm run format           # Prettier: single quotes, JSX attributes stay double
npm run format:check     # Fails if a file is unformatted
npm run smoke            # defaults to http://localhost:3000
```

For the live site, set `BASE_URL` first:

```powershell
$env:BASE_URL = "https://slotly-theta-seven.vercel.app"
npm run smoke
```

### Dependency updates

`.github/dependabot.yml` opens grouped weekly PRs: Prisma client and CLI move together, and the remaining dev dependencies batch their minor and patch updates into one PR. Majors are kept out of the group so each one arrives on its own, and major bumps for Prisma, Next.js, React, and `@types/node` are ignored on purpose — `@types/node` tracks the Node 24 runtime, and the rest are deliberate upgrades rather than PR-bot work. Merging a dependency PR is the CVE fix path: run `npm run typecheck`, `npm test`, and `npx next build` first, and remember Vercel keeps every deployment, so a bad release is one Instant Rollback away.

### CI

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`:

- Prettier check, TypeScript typecheck, and unit tests
- Integration tests against a disposable Postgres 16 service (`slotly_test`)
- Production build (`prisma migrate deploy` + `next build`) against a separate `slotly_ci` database

`.github/workflows/dependency-review.yml` fails a pull request that introduces a high-severity vulnerable dependency. It first probes the repository dependency graph and skips with a warning while the graph is unavailable, so a repository setting cannot turn every pull request red. Once `Settings > Code security > Dependency graph` is on, the gate starts enforcing automatically.

Once the first run is green, add `Verify` and `Dependency review` as required status checks in the `main` ruleset. Both workflows have read-only repository permissions.

### End-to-end tests

Playwright drives Chromium against a disposable database:

```powershell
$env:E2E_DATABASE_URL = "postgresql://postgres@localhost:5432/slotly_e2e"
npm run test:e2e
```

`test:e2e` resets that database's `public` schema, applies every migration, seeds demo data, and starts `next dev` on port 3100. The prepare step refuses a remote database unless `SEED_ALLOW_DESTRUCTIVE=1`, so it cannot wipe production. To run against an already-running server instead, set `PLAYWRIGHT_BASE_URL` and skip the managed server.

Install the browser once with `npx playwright install chromium`. If the Playwright CDN is unreachable, point `PLAYWRIGHT_CHROMIUM_EXECUTABLE` at an installed Chromium binary instead.
