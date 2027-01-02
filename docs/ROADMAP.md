# Slotly — Roadmap & Progress Tracker

Six weeks at roughly **8–12 hours per week**. Each week has a concrete deliverable and an acceptance test. Tick boxes as you go.

**Guiding rule:** finish a week before starting the next. Depth beats breadth.

---

## Week 1 — Foundation

- [x] Create the Next.js (App Router) + TypeScript project
- [x] Set up Postgres (Neon) and connect Prisma
- [x] Add staff auth and a protected route (custom JWT sessions; see [Decisions](DECISIONS.md))
- [x] Deploy to Vercel
- [x] Add `.env.example` and keep secrets out of git
- [x] Initial README with run instructions

**Done when:** `/dashboard` renders on the live URL behind a login.

---

## Week 2 — Services & stylists

- [x] Prisma models for `Business`, `Service`, `Stylist`, `StylistService`
- [x] Migration + seed script (1 business, 3 stylists, 5 services)
- [x] Service CRUD (name, duration, buffer, price, active)
- [x] Stylist CRUD + assign services to stylists
- [x] Zod validation on public and admin write endpoints

**Done when:** you can create "Haircut — 30 min — 10 min buffer" and attach two stylists from the UI.

---

## Week 3 — Availability & the slot engine

- [x] Models for `AvailabilityRule`, `TimeOff`, `Booking`
- [x] `lib/slots.ts` — pure `getAvailableSlots()` function
- [x] `lib/timezone.ts` — IANA conversions (Luxon)
- [x] Availability rule editor (weekly, per stylist)
- [x] Time-off creation
- [x] Unit tests: normal day, buffer, overlap, past, lead time, advance window, **DST spring-forward**, **DST fall-back**

**Done when:** the availability endpoint returns correct slots and the full test suite passes.

---

## Week 4 — Booking flow & concurrency

- [x] Raw SQL migration with the `btree_gist` exclusion constraint (`no_overlap`)
- [x] `POST /api/public/[slug]/bookings` inside a transaction; map constraint violation → `409`
- [x] Public booking flow UI (service → stylist → date → slot → details)
- [x] Confirmation email with the token link via Resend (configure `RESEND_API_KEY`, `BOOKING_FROM_EMAIL`, `SITE_URL`, and `CRON_SECRET` in Vercel)
- [x] Concurrency integration test: two parallel requests → one success, one `409` (auto-prepared `TEST_DATABASE_URL`)

**Done when:** you cannot double-book, even when firing requests in parallel, and a customer receives a confirmation.

---

## Week 5 — Manage & operate

- [x] `/b/[token]` page: view, cancel, reschedule
- [x] Enforce the cancellation cutoff (24h) server-side
- [x] Dashboard booking list with week/status/stylist filters
- [x] Week calendar view in dashboard (FR-12)
- [x] "Any stylist" option in the booking flow (FR-11)
- [x] Mark `IN_PROGRESS` / `COMPLETED` / `NO_SHOW`, time-guarded so future appointments can't be started or no-showed
- [x] Role checks: stylist sees only own schedule; owner sees all (server-enforced)

**Done when:** cancel inside 24h is rejected, outside 24h works, and a stylist cannot edit another stylist's time off.

---

## Week 6 — Polish & ship

- [x] Time-zone rendering everywhere ("2:00 PM your time") — shown in salon time with an explicit zone label
- [x] Empty states, loading states, error messages
- [x] Seed data that makes the demo look real
- [x] Playwright test: public booking end to end
- [x] README: architecture sketch, decisions, screenshots, live link
- [x] Final deploy + HTTP smoke test (fresh-browser pass done: invalid manage link, branded 404, and dashboard actions)
- [x] Durable notification outbox with retry, a guarded cron route, and a dashboard drain
- [x] `.ics` download (FR-17) and weekly booking count (FR-18)
- [x] Demo appointments that always expose the status actions

**Done when:** a stranger can book on the live site in under 60 seconds.

---

## Definition of done (whole project)

- [x] Live demo URL in the README
- [x] Tests cover the slot engine and at least one end-to-end flow
- [x] No secrets in the repo; `.env.example` documented
- [x] Architecture sketch committed
- [x] Decision log kept up to date
- [x] Non-goals written down

---

## Progress log

Add one row per week (or per meaningful session).

| Date | Shipped | Blockers / notes |
|---|---|---|
| 2026-11-28 | Neon connected/migrated; public read APIs; `POST /api/public/[slug]/bookings`; unit tests + integration concurrency test | Rotate Neon password if chat/log shared; `TEST_DATABASE_URL` required for integration tests; delete temp test branch when done |
| 2026-11-29 | Week calendar view committed (`9d15f27`); MVP live at https://slotly-theta-seven.vercel.app/; smoke checks pass; docs/decision log updated | Playwright E2E still pending |
| 2026-11-30 | Resend confirmation email implemented; production logs no longer expose manage tokens | Add Resend env vars in Vercel and verify one live booking email; Playwright E2E still pending |
| 2026-11-30 | Availability days and all staff/customer time rendering now use the business zone (`src/lib/day-range.ts`); dashboard week start fixed east of UTC | Playwright E2E still pending |
| 2026-12-01 | Login and public booking rate limits (per IP, per account, and per recipient email) backed by a shared `RateLimitBucket` table | New migration applies through `prisma migrate deploy` on deploy; availability reads are still uncapped; Playwright E2E still pending |
| 2026-12-01 | Seed guard: refuses remote targets unless `SEED_ALLOW_DESTRUCTIVE=1`, always refuses `NODE_ENV=production`, prints the target without credentials, and is wired into `npx prisma db seed` | Seeded demo accounts still share `password123`; Playwright E2E still pending |
| 2026-12-01 | Security headers: HSTS, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy (with `no-referrer` on `/b/*`), Permissions-Policy, enforced `frame-ancestors`, and a report-only CSP | Full CSP needs nonces/dynamic rendering; Playwright E2E still pending |
| 2026-12-01 | Error monitoring: `onRequestError` plus a JSON log line, optional `ERROR_WEBHOOK_URL` forwarding, and a CSP report collector at `/api/csp-report`; paths and emails are scrubbed before reporting | No client-side error capture and no historical store; Playwright E2E still pending |
| 2026-12-02 | Database-backed health check: `/api/health` runs a bounded `SELECT 1`, returns 503 with `database: down`, reports failures at most once per 5 minutes per instance, and sends `Cache-Control: no-store` | Unreachable hosts are bounded by the driver's ~5s connect timeout; Playwright E2E still pending |
| 2026-12-02 | Playwright E2E: guarded prepare script resets/migrates/seeds a disposable database, managed `next dev` server, and 4 journeys covering auth, booking/cancel, and reschedule | Requires Chromium and `E2E_DATABASE_URL`; suite is serial and dev-server based |
| 2026-12-02 | New-booking staff email: the owner and assigned stylist get the customer's contact details and notes alongside the customer confirmation; both sends run in parallel and stay best-effort | Notification recipients are `OWNER` users plus the stylist's linked user; there is no per-user opt-out |
| 2026-12-02 | Customer change emails: cancelling sends a receipt with a rebook link, rescheduling sends the old and new times with the manage link; both reuse the best-effort delivery helper | Staff are not emailed about changes yet; the dashboard is the source of truth for updates |
| 2026-12-06 | Staff change emails: the owner and assigned stylist also get a notice when a customer cancels or reschedules; customer and staff sends run concurrently through one best-effort runner | Recipients are shared with the new-booking notice, so there is still no per-user opt-out |
| 2026-12-06 | Customer notes in the dashboard: list and week views show the booking note, with newlines preserved, and seeded bookings carry sample notes | Notes are read-only here; staff cannot edit them from the dashboard |
| 2026-12-06 | Integration suite unblocked: a guarded global setup rebuilds the test schema through the shared E2E migrator, and 7/7 tests pass; also fixed overlap detection so a Prisma 6 exclusion violation (`23P01`, `PrismaClientUnknownRequestError`) maps to `409` instead of `500` | `npm run test:integration` resets `TEST_DATABASE_URL` every run; remote targets need `SEED_ALLOW_DESTRUCTIVE=1` |
| 2026-12-06 | Realistic demo seed: 6 customers and 22 bookings across last, current, and next week for all three stylists, covering `CONFIRMED`, `COMPLETED`, `NO_SHOW`, and `CANCELLED`, with notes on upcoming visits; every appointment is guarded to 09:00-16:00 salon time (stored as UTC), and week cards no longer wrap "No-show" | Statuses are derived from the clock, so a run late in the week shows a mostly completed week; demo accounts still share `password123` |
| 2026-12-06 | Empty, loading, and error states: shared `LoadingBlock` / `EmptyState` / `ErrorState` primitives, a branded 404 and root error boundary, retry actions on failed loads, an invalid-manage-link page, and filtered-empty vs. empty-week dashboard messaging | The invalid-manage-link check is a manual/temporary Playwright check, not a permanent fifth journey; the E2E suite stays at four |
| 2026-12-06 | Refactor: shared API error handling via `src/server/api-error.ts` (`isApiError` + `apiErrorResponse`); every API route catch block now delegates to it, removing duplicated `instanceof` chains and the per-handler fallback | Behavior preserved (4xx pass through, unexpected log + 500); staff bookings `status` filter now parses via `parseStatus` instead of `as any` | Next refactor candidate: shared client-side fetch error handling; remaining `any`s in tests and a few client components |
| 2026-12-07 | Refactor: shared client API error handling via `src/lib/api-error.ts` (`ApiError`, `getJson`, `toErrorMessage`); booking flow, manage booking, login, and staff dashboard clients now fetch through `getJson` instead of inline `res.ok` checks | Behavior preserved via fallbacks and error states; availability client also dropped its last `any` | Remaining `any`s in integration test fixtures; then shared date/number formatters |
| 2026-12-07 | `IN_PROGRESS` booking status: staff can start a confirmed appointment, then complete or no-show it; active-slot queries and the DB exclusion constraint include it, and the seed marks currently-running demo appointments as in progress | `IN_PROGRESS` blocks the slot but cannot be cancelled; customers still cannot modify a started booking |
| 2026-12-07 | Status actions are time-guarded: `Start`/`Complete` unlock 15 minutes before the start, `No-show` only at/after it, enforced on the server and reflected in the dashboard | Seeded future appointments correctly show no actions until their time; the guard uses server time |
| 2026-12-07 | FR-11 "Any stylist": availability merges distinct free starts across eligible stylists, and booking assigns the least-loaded free stylist inside the transaction, retrying another candidate if the exclusion constraint rejects a concurrent insert | The assigned stylist is returned in the booking response and shown on the confirmation page; reschedule keeps the existing stylist |
| 2026-12-07 | Final README/docs pass: current test counts, feature list, architecture notes, known limitations/future work, refreshed product screenshots, and a measured availability latency | Coulds (`.ics`, weekly count) and the email outbox were still future work at this point |
| 2026-12-08 | Seed now replaces one demo day with a live in-progress appointment and one starting soon, so the dashboard always offers Start/Complete/No-show; production demo database reseeded and live actions verified | The replacement shifts that day's other fake bookings; seed statuses still depend on the clock |
| 2026-12-09 | FR-17 `.ics` download and FR-18 bookings-this-week count; durable `EmailOutbox` written with each booking change, claimed with `SKIP LOCKED`, retried with backoff, drained by the dashboard and a secret-gated daily cron, with 30-day pruning of sent mail | Delivery is at-least-once, so a crash can duplicate a message; Vercel Hobby allows only one cron run per day, hence the dashboard drain |
| 2026-12-27 | BL-01: email delivery moved off the request path with Next.js `after()` — booking, cancel, and reschedule routes kick a per-booking drain after the response; dashboard refresh drains up to 5 due rows after the response; service transactions only enqueue; daily cron remains the safety net | Failed sends still retry with backoff on the next drain/cron; immediate kicks are best-effort, the outbox is durable |
| 2027-01-01 | BL-02: staff/owner override for cancel and reschedule — guarded staff endpoints and dashboard actions for upcoming bookings, allowed inside the customer 24h cutoff but not after start; shared slot/conflict re-check, `Booking` audit fields, and customer + staff outbox emails scheduled after the response | Audit fields keep only the latest staff reschedule/cancel actor, not a full change history; customer token policies are unchanged |
| 2027-01-01 | Multi-tenant foundation and security prerequisites: tenant-scoped customers/outbox with fair claiming, central tenant context, tenant-isolation integration matrix, per-tenant public rate limits, session version revocation, login/HTTP hardening, minimal health, seed password gating, `no-store` API responses, and login-page/subject sanitization | RLS (BL-12), provisioning (BL-20), and later tenant features remain unchecked; local dev DB migrations need to be applied before running the app against the new schema |
| 2027-01-02 | BL-20 tenant provisioning: idempotent `npm run provision` CLI creates `Business` + first `OWNER` (generated one-time password or `PROVISION_OWNER_PASSWORD`), optional `--demo` starter catalogue without customers/bookings, `--reset-owner-password` rotation, remote-demo/production guards, unit + integration coverage, and `docs/TENANT-PROVISIONING.md` operator runbook | No self-serve signup or platform admin console yet (BL-21+); real tenants should be handed the generated password securely or use `--reset-owner-password` |
| 2027-01-02 | BL-12 Postgres row-level security: forced RLS policies on all tenant-owned tables, restricted `slotly_app` role, `withTenant`/`withAdmin` transaction-local context helpers, server/route refactors, RLS integration tests, and Neon pooling notes | Raw Prisma client is no longer exported to app code; admin/system paths must use `withAdmin` deliberately; existing Neon migrations must be applied before deploying this change |
| | | |
| | | |
| | | |
| | | |
