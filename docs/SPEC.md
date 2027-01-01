# Slotly — Specification

**Scenario:** one salon ("Fade & Co."), **3 stylists**, **5 services**. Customers book without an account via a public page. Staff log in to manage the schedule.

The scope is deliberately small but contains every hard problem: availability math, time zones, concurrency, tokens, and permissions.

---

## 1. Roles & permissions

| Role | Can do |
|---|---|
| **Customer** | Book, view, cancel, reschedule via an emailed link. No account. |
| **Stylist** | Log in, see own calendar, block time off. |
| **Owner (admin)** | Manage services, stylists, availability, and all bookings. |

---

## 2. Core flows

1. **Book** — customer picks service → stylist (or "any") → date → slot → enters name/email/phone → gets confirmation email with a manage link.
2. **Manage** — customer opens the token link, sees the appointment, cancels or reschedules within the cutoff window.
3. **Operate** — staff view the week calendar, filter bookings, start appointments (`IN_PROGRESS`), mark `COMPLETED` / `NO_SHOW`, and block time off.

---

## 3. Data model (Prisma)

```prisma
model Business {
  id       String @id @default(cuid())
  name     String
  slug     String @unique            // "fade-and-co"
  timezone String                    // IANA, e.g. "America/New_York"
}

model User {
  id           String @id @default(cuid())
  businessId   String
  email        String @unique
  passwordHash String                // or external auth id
  name         String
  role         Role                  // OWNER | STYLIST
}

model Stylist {
  id         String  @id @default(cuid())
  businessId String
  name       String
  color      String                  // "#e11d48" used on the calendar
  isActive   Boolean @default(true)
  services   StylistService[]
}

model Service {
  id             String @id @default(cuid())
  businessId     String
  name           String              // "Haircut"
  durationMin    Int                 // 30
  bufferAfterMin Int    @default(10) // cleanup time
  priceCents     Int
  isActive       Boolean @default(true)
}

model StylistService {               // many-to-many
  stylistId String
  serviceId String
  @@id([stylistId, serviceId])
}

model AvailabilityRule {             // recurring weekly
  id        String @id @default(cuid())
  stylistId String
  weekday   Int                    // 0 = Sun … 6 = Sat
  startTime String                 // "09:00" local wall-clock
  endTime   String                 // "17:00" local wall-clock
}

model TimeOff {                      // one-off exceptions
  id        String   @id @default(cuid())
  stylistId String
  startsAt  DateTime // UTC
  endsAt    DateTime // UTC
  reason    String?
}

model Customer {
  id    String  @id @default(cuid())
  email String  @unique
  name  String
  phone String?
}

model Booking {
  id           String        @id @default(cuid())
  businessId   String
  stylistId    String
  serviceId    String
  customerId   String
  startsAt     DateTime      // UTC
  endsAt       DateTime      // UTC
  blockedUntil DateTime      // endsAt + buffer; used for overlap checks
  status       BookingStatus @default(CONFIRMED)
  cancelToken         String        @unique   // emailed manage link
  notes               String?
  cancelledAt         DateTime?
  cancelledByUserId   String?       // staff actor; null for customer cancel
  rescheduledAt       DateTime?
  rescheduledByUserId String?       // staff actor; null for customer reschedule
  rescheduledFrom     DateTime?     // previous startsAt after a reschedule
}

enum Role          { OWNER STYLIST }
enum BookingStatus { PENDING CONFIRMED IN_PROGRESS CANCELLED COMPLETED NO_SHOW }
```

Notes:

- `blockedUntil` is set in application code as `endsAt + service.bufferAfterMin`.
- `PENDING` is reserved in the enum for a future approval flow; no code path creates it, so every booking starts as `CONFIRMED`.
- Only `PENDING`, `CONFIRMED`, and `IN_PROGRESS` block a slot; the others free it.
- All timestamps are stored in **UTC**. Local time exists only at the UI/API edge, and the UI renders in the business's zone.
- `EmailOutbox` stores the rendered subject/body, recipients, status (`PENDING`, `PROCESSING`, `SENT`, `FAILED`), attempt count, `nextAttemptAt`, and the last error. Rows are written in the same transaction as the booking change; the body snapshot means a retry does not depend on the booking still existing.

---

## 4. Concurrency: prevent double-booking in the database

Add this in a **raw SQL migration** (Prisma cannot express exclusion constraints):

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "Booking"
ADD CONSTRAINT no_overlap
EXCLUDE USING gist (
  "stylistId" WITH =,
  tsrange("startsAt", "blockedUntil", '[)') WITH &&
) WHERE (status IN ('PENDING', 'CONFIRMED', 'IN_PROGRESS'));
```

Result: two customers submitting the same slot simultaneously → exactly one succeeds, the other receives **409 Conflict**. Correctness does not depend on a UI check.

---

## 5. Slot generation — the core algorithm

A pure function, independent of the database, fully unit-testable:

```text
getAvailableSlots(stylist, service, dateRange, now, businessTz):
  1. For each day in dateRange:
       - find AvailabilityRules for that weekday
       - generate candidate starts every 15 min:
           from startTime to (endTime - service.durationMin)
  2. Drop candidates that:
       - are before now + leadTimeMin            (e.g. cannot book < 2h ahead)
       - are after now + maxAdvanceDays           (e.g. 60 days)
       - overlap any active Booking               (candidate + duration + buffer  ∩  startsAt→blockedUntil)
       - overlap any TimeOff
       - would spill past endTime                 (duration + buffer must fit)
  3. Convert UTC → business time zone (and label it explicitly)
  4. Return ISO strings
```

**"Any stylist":** run the same pure engine once per eligible stylist and merge by start time. The booking request re-runs the engine, picks the least-booked free candidate (deterministic id tie-break), and retries the next candidate if the exclusion constraint rejects a concurrent insert.

Rules that force careful thinking (and therefore tests):

- **DST:** on spring-forward day, 02:00–03:00 does not exist. Use IANA zones via `luxon` or `date-fns-tz`. Store UTC; never do `+1 hour` arithmetic on local wall-clock times.
- **Buffer:** a 30-min haircut with a 10-min buffer occupies 40 minutes in the conflict check.
- **Lead time / advance window** are configurable business settings, not constants.

---

## 6. API surface

### Public (no auth)

```text
GET  /api/public/[slug]/services
GET  /api/public/[slug]/stylists?serviceId=...
GET  /api/public/[slug]/availability?stylistId=&serviceId=&from=&to=&tz=   # stylistId=any aggregates
POST /api/public/[slug]/bookings              → { customer, stylistId, serviceId, startsAt }
GET  /api/public/bookings/[token]             → booking + allowed actions
GET  /api/public/bookings/[token]/calendar    → text/calendar (`.ics`, UTC)
POST /api/public/bookings/[token]/cancel
POST /api/public/bookings/[token]/reschedule  → { startsAt }
```

### Internal

```text
GET  /api/cron/email-outbox    → retry due outbox rows (Authorization: Bearer CRON_SECRET)
```

### Staff (auth)

```text
GET/POST/PATCH  /api/services
GET/POST/PATCH  /api/stylists
GET/PUT         /api/stylists/[id]/availability
POST            /api/stylists/[id]/time-off
GET             /api/staff/bookings?from=&to=&stylistId=&status=
PATCH           /api/staff/bookings/[id]       → status: in_progress | completed | no_show
GET             /api/staff/bookings/[id]/availability?from=&to=
POST            /api/staff/bookings/[id]/cancel
POST            /api/staff/bookings/[id]/reschedule → { startsAt }
```

### Availability response

```json
{
  "tz": "America/New_York",
  "slots": ["2026-11-24T14:00:00.000Z", "2026-11-24T14:30:00.000Z"]
}
```

---

## 7. Screens

| Route | Purpose |
|---|---|
| `/book/[slug]` | Pick service → stylist (or "Any stylist") → date → slot → details |
| `/b/[token]` | "Your appointment" — cancel / reschedule within cutoff; download `.ics` |
| `/login` | Staff login |
| `/dashboard` | Week calendar, bookings-this-week count, booking list, filters, status actions, staff cancel/reschedule override |
| `/dashboard/services` | Service CRUD |
| `/dashboard/stylists` | Stylist CRUD + service assignment |
| `/dashboard/availability` | Weekly rules + time off |

---

## 8. Repository layout

```text
src/
  app/
    (public)/[slug]/...          # booking flow
    (public)/b/[token]/...       # manage booking
    (dashboard)/dashboard/...    # staff
    api/...
  lib/
    db.ts
    auth.ts
    slots.ts                     # pure slot engine (the star)
    timezone.ts
    email.ts                     # Resend in prod, console.log in dev
  server/
    bookings/create.ts           # transaction + conflict handling
    ...
prisma/
  schema.prisma
  migrations/
  seed.ts
tests/
  unit/slots.test.ts
  e2e/booking.spec.ts
```

---

## 9. Non-goals (deliberately deferred)

Payments · multi-business signup / true multi-tenancy · SMS · recurring appointments · waitlists · native app · real-time sync.

Each is a project of its own. Stating that you scoped them out on purpose is a plus in interviews.

---

## 10. Decision log

| Decision | Choice | Why |
|---|---|---|
| Auth | Custom JWT sessions + bcrypt hashes (see `DECISIONS.md` D-05) | Keeps phase 1 on free tiers and dependency-light; the trade-off is owning password/session security |
| Architecture | Modular monolith | One codebase, clear modules; no premature services |
| Conflict safety | Postgres exclusion constraint | Correct under concurrency; not a UI-only guard |
| Time handling | Store UTC, IANA zones at edges | DST-safe; testable |
| Customer identity | Unique email + signed token link | No account/password surface for the public |
| Hosting | Vercel + managed Postgres (Neon/Supabase) | No server administration required |
