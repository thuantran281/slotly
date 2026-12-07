# Slotly — Interview Notes

What to say, and what to be ready to show.

---

## The four headline talking points

1. **"I store UTC and convert at the edges using IANA time zones."**
   Proof: the DST unit tests (spring-forward and fall-back).

2. **"Double-booking is prevented by a Postgres exclusion constraint, so it's correct under concurrent requests."**
   Proof: the raw SQL migration and the two-parallel-requests test.

3. **"Slot generation is a pure function with many unit tests, decoupled from the database."**
   Proof: `lib/slots.ts` and `tests/unit/slots.test.ts`.

4. **"Public customers use signed token links, not accounts, so there's no password surface."**
   Proof: the `/b/[token]` flow and the cutoff enforcement server-side.

---

## Likely questions and answers

**How do you prevent double-booking?**
> "The UI filters slots, but the guarantee is in the database. There's a GiST exclusion constraint on `(stylistId, tstzrange(startsAt, blockedUntil))` for active bookings. If two requests race, one insert fails and I map it to a 409."

**Why store UTC and not local time?**
> "Local wall-clock times are ambiguous around DST. Store instants in UTC, keep the business's IANA zone, and convert only when rendering or generating slots. A 2:00 AM slot on spring-forward day simply doesn't exist, and my tests cover that."

**How does slot generation work?**
> "It's a pure function. It expands weekly rules into 15-minute candidates, subtracts duration and buffer, removes overlaps with bookings and time off, applies lead time and the advance window, then labels each instant in the business's zone. No database calls inside, so it's cheap to test."

**How do customers manage bookings without accounts?**
> "Each booking gets an unguessable token, emailed as a link. The token grants view/cancel/reschedule for that one booking. Cutoffs are enforced on the server, not in the UI."

**Why not payments or multi-tenancy?**
> "Deliberate scope. Those are separate products' worth of complexity. I'd rather ship a reliable single-business app with tested edge cases than three half-built features."

**What would you do next?**
> "Waitlist for full days, recurring appointments, and SMS reminders. The data model already separates availability from bookings, so those slot in without a rewrite."

---

## 60-second demo script

1. Open the live public page. Pick **Haircut**, then a stylist, then a date.
2. Point out the slot grid and say, "these come from the pure slot engine."
3. Book with a test email. Show the confirmation page.
4. Open the emailed token link. Reschedule to a different slot.
5. Open the dashboard: the booking moved; the old slot is free again.
6. Cancel it. Show the slot reappear.
7. (Optional) Show the exclusion-constraint test output.

---

## Things to be honest about

- It is a **single-business** app; multi-tenancy was out of scope.
- Auth is a small custom JWT-session layer using bcrypt for password hashing; it is not a managed auth provider.
- There is no payment flow; the price is display-only.
- Hosting is managed (Vercel + managed Postgres), not self-operated infrastructure.

Being clear about boundaries reads as senior, not weak.
