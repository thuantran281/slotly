# Slotly — Decision log

Short, durable decisions made while building v1. Update this when a choice changes how the app is built or operated.

| ID | Decision | Why | Trade-off / follow-up |
|---|---|---|---|
| D-01 | Store all timestamps in UTC; convert with IANA zones only at the edges (slot generation and rendering). | Local wall-clock times are ambiguous around DST; UTC instants are unambiguous. | Public booking, manage, dashboard, and availability screens now resolve days and render times in the **business** zone via `src/lib/day-range.ts`, so a viewer's device zone never shifts an appointment. |
| D-02 | Prevent double-booking with a Postgres GiST exclusion constraint on `(stylistId, tstzrange(startsAt, blockedUntil))`, not just application checks. | UI checks are advisory; the database is the final guard under concurrent requests. | Requires a raw SQL migration and maps constraint violations to `409`. |
| D-03 | Slot generation lives in a pure function (`src/lib/slots.ts`) with no database calls. | Makes the hard business rules fast to test and reusable from both availability and booking paths. | Callers must pass in bookings/time-off; the function does not fetch them itself. |
| D-04 | Customers manage bookings with an unguessable per-booking token instead of accounts. | Keeps the public flow account-free and avoids a customer password surface. | Token is a bearer credential; treat the manage URL like a password. It is delivered by email and is not logged in production. |
| D-05 | Staff auth uses custom JWT sessions signed with `SESSION_SECRET`, with bcrypt password hashes. | Keeps phase 1 at $0 and dependency-light. **This deviates from the original "managed auth" constraint in `REQUIREMENTS.md`.** | We own password/session handling; a managed provider would be the safer v2 choice. |
| D-06 | Host on Vercel with Neon Postgres; use pooled `DATABASE_URL` for the app and direct `DATABASE_URL_UNPOOLED` for Prisma migrations during build. | Managed infrastructure matches the non-goals; no servers to operate in v1. | Build depends on the database being reachable; production data must never be seeded casually. |
| D-07 | Keep payments, multi-tenancy, SMS, and recurring bookings out of v1. | Each would change the product or data model; depth beats breadth for this portfolio project. | Captured in the `REQUIREMENTS.md` parking lot, not in code. |
| D-08 | Send booking confirmations with Resend through a thin server-side email adapter. | Transactional email is not built into Next.js or Vercel; Resend is simple, cheap for a demo, and keeps provider details out of booking logic. | Requires a verified sender and Vercel env vars. Email failures are logged but do not block or roll back a confirmed booking. |
