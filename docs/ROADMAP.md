# Slotly — Roadmap & Progress Tracker

Six weeks at roughly **8–12 hours per week**. Each week has a concrete deliverable and an acceptance test. Tick boxes as you go.

**Guiding rule:** finish a week before starting the next. Depth beats breadth.

---

## Week 1 — Foundation

- [x] Create the Next.js (App Router) + TypeScript project
- [x] Set up Postgres (Neon) and connect Prisma
- [ ] Add auth (Clerk or Auth.js) and a protected route
- [ ] Deploy "hello world" to Vercel
- [x] Add `.env.example` and keep secrets out of git
- [x] Initial README with run instructions

**Done when:** `/dashboard` renders on the live URL behind a login.

---

## Week 2 — Services & stylists

- [x] Prisma models for `Business`, `Service`, `Stylist`, `StylistService`
- [x] Migration + seed script (1 business, 3 stylists, 5 services)
- [ ] Service CRUD (name, duration, buffer, price, active)
- [ ] Stylist CRUD + assign services to stylists
- [x] Zod validation on public API inputs (booking/admin CRUD validation pending)

**Done when:** you can create "Haircut — 30 min — 10 min buffer" and attach two stylists from the UI.

---

## Week 3 — Availability & the slot engine

- [x] Models for `AvailabilityRule`, `TimeOff`, `Booking`
- [x] `lib/slots.ts` — pure `getAvailableSlots()` function
- [x] `lib/timezone.ts` — IANA conversions (Luxon)
- [ ] Availability rule editor (weekly, per stylist)
- [ ] Time-off creation
- [x] Unit tests: normal day, buffer, overlap, past, lead time, advance window, **DST spring-forward**, **DST fall-back**

**Done when:** the availability endpoint returns correct slots and the full test suite passes.

---

## Week 4 — Booking flow & concurrency

- [x] Raw SQL migration with the `btree_gist` exclusion constraint (`no_overlap`)
- [x] `POST /api/public/[slug]/bookings` inside a transaction; map constraint violation → `409`
- [ ] Public booking flow UI (service → stylist → date → slot → details)
- [ ] Confirmation email with the token link (dev log done; Resend in prod pending)
- [x] Concurrency integration test: two parallel requests → one success, one `409` (opt-in via `TEST_DATABASE_URL`)

**Done when:** you cannot double-book, even when firing requests in parallel, and a customer receives a confirmation.

---

## Week 5 — Manage & operate

- [x] `/b/[token]` page: view, cancel, reschedule
- [x] Enforce the cancellation cutoff (24h) server-side
- [x] Dashboard booking list with week/status/stylist filters
- [x] Week calendar view in dashboard (FR-12)
- [x] Mark `COMPLETED` / `NO_SHOW`
- [x] Role checks: stylist sees only own schedule; owner sees all (server-enforced)

**Done when:** cancel inside 24h is rejected, outside 24h works, and a stylist cannot edit another stylist's time off.

---

## Week 6 — Polish & ship

- [ ] Time-zone rendering everywhere ("2:00 PM your time")
- [ ] Empty states, loading states, error messages
- [ ] Seed data that makes the demo look real
- [ ] Playwright test: public booking end to end
- [ ] README: architecture sketch, decisions, screenshots, live link
- [ ] Final deploy + smoke test on a fresh browser

**Done when:** a stranger can book on the live site in under 60 seconds.

---

## Definition of done (whole project)

- [ ] Live demo URL in the README
- [ ] Tests cover the slot engine and at least one end-to-end flow
- [ ] No secrets in the repo; `.env.example` documented
- [ ] Architecture sketch committed
- [ ] Decision log kept up to date
- [ ] Non-goals written down

---

## Progress log

Add one row per week (or per meaningful session).

| Date | Shipped | Blockers / notes |
|---|---|---|
| 2026-11-28 | Neon connected/migrated; public read APIs; `POST /api/public/[slug]/bookings`; unit tests + integration concurrency test | Rotate Neon password if chat/log shared; `TEST_DATABASE_URL` required for integration tests; delete temp test branch when done |
| | | |
| | | |
| | | |
| | | |
| | | |
