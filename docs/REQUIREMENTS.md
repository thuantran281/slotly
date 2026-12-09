# Slotly — Requirements & Scope Contract

This file is the **single source of truth for what v1 is**. If something isn't in here, it isn't built in v1.

Keep it short on purpose. No UML, no 40-page SRS. Every requirement has a testable "done when."

---

## 1. Goal & constraints

**Goal:** a publicly usable booking app for one salon, with 3 stylists and 5 services, that demonstrates real application logic (slots, time zones, concurrency, token links, roles) on a résumé.

**Fixed constraints:**

- One developer, ~8–12 h/week for 6 weeks
- TypeScript / Next.js, Postgres, Prisma, managed auth
- Phase 1 cost: **$0/month** (free tiers, no purchased domain)
- No self-hosted infrastructure in phase 1 — that is the separate DevOps capstone

**Priority model (MoSCoW):**

- **Must** — v1 is not done without it
- **Should** — do it if the Musts are solid
- **Could** — only with time left over
- **Won't** — explicitly excluded from v1; goes to the parking lot

---

## 2. Functional requirements

### Must (v1)

| ID | Requirement | Done when… |
|---|---|---|
| FR-01 | A customer can book without an account: service → stylist → date → slot → name/email/phone | a full booking completes on the live site |
| FR-02 | Slots are generated from weekly availability, service duration, buffer, lead time, and max advance | the slot engine returns correct slots for a normal day |
| FR-03 | Overlapping bookings are rejected at the database level | two parallel requests to the same slot → one `201`, one `409` |
| FR-04 | All timestamps are stored in UTC and rendered in the business's IANA time zone | DST spring-forward and fall-back unit tests pass; the booking page labels the zone it shows |
| FR-05 | A confirmation email with a manage link is sent on booking | the link opens the correct booking (logged in dev) |
| FR-06 | A customer can view, cancel, and reschedule via the token link, with a 24h cutoff | cancel inside 24h is rejected server-side; outside works |
| FR-07 | Staff log in with two roles: `OWNER` and `STYLIST` | a stylist cannot reach owner routes |
| FR-08 | Owner can CRUD services, stylists, weekly availability, and time off | all four are editable from the UI |
| FR-09 | Stylist sees only own bookings; owner sees all | role-filtered list verified with two accounts |
| FR-10 | Bookings carry status `CONFIRMED` / `IN_PROGRESS` / `CANCELLED` / `COMPLETED` / `NO_SHOW` | staff can start, complete, or no-show a booking and filters work |

### Should (v2, after Musts are solid)

| ID | Requirement | Done when… |
|---|---|---|
| FR-11 | "Any stylist" option in the booking flow | selecting it aggregates everyone's free slots |
| FR-12 | Week calendar view in the dashboard | bookings appear on the correct day/stylist |
| FR-13 | Filter bookings by stylist, status, and date range | filters combine correctly |
| FR-14 | Realistic seed data | a demo looks alive in 30 seconds |
| FR-15 | Validation, empty states, and clear errors | no raw exceptions shown to users |

### Could (built after the Musts and Shoulds were solid)

| ID | Requirement | Status |
|---|---|---|
| FR-16 | Optional notes on a booking | Built (creation + staff/customer views) |
| FR-17 | Download an `.ics` calendar file | Built (`/api/public/bookings/[token]/calendar`) |
| FR-18 | Simple weekly booking count | Built (dashboard header) |

### Won't (v1) — parking lot

Payments · SMS · multi-business signup / true tenancy · waitlists · recurring appointments · real-time updates · native app · custom purchased domain · reviews / loyalty · admin analytics dashboard · Kubernetes / Terraform / CI-CD (separate DevOps capstone) · self-built auth.

**Do not "just add" any of these.** Put them in the parking lot below.

---

## 3. Business rules (the logic we must implement)

These are the rules that make this more than CRUD. They live in pure functions under `src/lib/`, **not** in React components or API handlers. The UI displays them; the server enforces them; the database is the final guard.

| ID | Rule | Enforced by |
|---|---|---|
| BR-01 | Bookable slots start every 15 min inside a stylist's weekly rule, and `duration + buffer` must fit before closing | `lib/slots.ts` |
| BR-02 | An active booking occupies `[startsAt, endsAt + buffer)`; only `PENDING` / `CONFIRMED` / `IN_PROGRESS` block a slot | `lib/slots.ts` + DB exclusion constraint |
| BR-03 | No booking may overlap another booking or a time-off window for the same stylist | DB constraint + transaction |
| BR-04 | Bookings require `now + leadTimeMin <= startsAt <= now + maxAdvanceDays` | `lib/slots.ts` + server re-check |
| BR-05 | Local times that don't exist on DST spring-forward are never offered; all storage is UTC | `lib/timezone.ts` |
| BR-06 | A stylist can only be booked for services explicitly assigned to them | server validation |
| BR-07 | Price is derived from the Service record, never accepted from the client | server |
| BR-08 | Cancel/reschedule only while `startsAt - now >= 24h` and status is active | `lib/booking-rules.ts` |
| BR-09 | Transitions: `PENDING → CONFIRMED / CANCELLED`, `CONFIRMED → IN_PROGRESS / CANCELLED / COMPLETED / NO_SHOW`, `IN_PROGRESS → COMPLETED / NO_SHOW`; terminal states can't be reopened; cancelling frees the slot | `lib/booking-rules.ts` |
| BR-10 | A stylist may view/change only their own bookings and availability; owner may view all | server permission checks |
| BR-11 | Each booking has a unique unguessable token granting manage rights for that booking only | server |
| BR-12 | "Any stylist" aggregates distinct free slots across assigned stylists and books the least-loaded free one (Should) | `lib/slots.ts` + `server/bookings.ts` |
| BR-13 | Status actions are time-guarded: start/complete unlock 15 min before the start, no-show only at/after it | `lib/booking-rules.ts` + server |

**Rule of thumb:** if a React component contains an `if` about booking validity, that rule is in the wrong place.

---

## 4. Non-functional requirements

| ID | Requirement | Done when… |
|---|---|---|
| NFR-01 | Slot generation is a pure function, DB-independent | unit tests run without a database |
| NFR-02 | Input validation on every write endpoint | invalid payload returns `400`, never a 500 |
| NFR-03 | Secrets only in env vars; `.env.example` committed | repo scan finds no real keys |
| NFR-04 | Queries go through Prisma (parameterized) | no string-concatenated SQL |
| NFR-05 | Availability endpoint responds under 500ms on a small dataset | measured once locally, recorded in README |
| NFR-06 | Mobile responsive and keyboard usable | booking flow works at 375px width and by keyboard |
| NFR-07 | Tests follow [TESTING.md](TESTING.md): unit, integration, e2e, smoke | the agreed minimum set passes locally and on deploy |
| NFR-08 | Live demo URL and README with decisions | a stranger can open and run it |
| NFR-09 | Notifications are durable: a provider outage never loses a booking email | a failed send is retried with backoff and ends `FAILED` only after six attempts |

---

## 5. Acceptance test for the whole release

A stranger opens the live URL, books a haircut with a stylist on a chosen date, receives the manage link, reschedules once, cancels once, and sees the freed slot become bookable again — while two simultaneous booking attempts for the same slot produce one success and one conflict.

If that works, v1 is done. Anything else is a parking-lot item.

---

## 6. Scope-control rules (the anti-over-engineering part)

1. **No requirement enters Must without a "done when."** If you can't test it, it's not a requirement.
2. **Fixed capacity:** to add a new Must, move an existing Must to Should. The deadline doesn't move.
3. **New ideas go to the parking lot immediately**, never straight into code. Review the lot at week boundaries only.
4. **The "new dependency rule":** if a feature needs new infrastructure, a new auth model, or a new data model, it is v2 by default.
5. **Boring tech wins.** Prefer the platform's built-in feature over adding a library or a service.
6. **Build the smallest complete slice** of each feature before polishing any part of it.
7. If you're unsure whether something is scope creep, it is.

---

## 7. Parking lot (ideas captured, not built)

| Idea | Why it's parked | Reconsider when… |
|---|---|---|
| Payments / Stripe | Separate product, adds webhooks + money edge cases | v2 or a different project |
| Multi-tenant signup | Changes the whole data model | never for this project |
| Waitlist | Needs notification + queue design | after v1 is deployed |
| Kubernetes / Terraform | Different skill track (DevOps capstone) | after the app is shipped |
| Buying a custom domain | Costs money; free subdomain works | if the project gets real users |

---

## 8. Change log

| Date | Change | Moved from → to |
|---|---|---|
| 2026-12-09 | FR-17 `.ics` download and FR-18 weekly count implemented; notifications moved to a durable outbox with retry (NFR-09) | Could → built; email reliability → must-have behavior |
| | | |
