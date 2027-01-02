# Tenant provisioning runbook

Use this runbook to create a clean salon (`Business`) and its first `OWNER` in one command, then hand over access. It replaces manual SQL or running the demo seed against a real tenant.

`prisma db seed` is **demo-only** and destructive: it wipes every table before inserting fake customers and bookings. Never run it against a real tenant. `npm run provision` is separate, non-destructive (it only creates rows), and never creates customers or bookings.

## Prerequisites

1. Dependencies installed: `npm install`.
2. The target database in `DATABASE_URL` (the CLI loads `.env` from the repo root; shell values take precedence).
3. Migrations applied to that database:

   ```bash
   npx prisma migrate deploy
   ```

4. The app's `SITE_URL` set for the environment you are provisioning, so printed links point at the right host. If unset on Vercel, the script uses `VERCEL_URL`; locally it defaults to `http://localhost:3000`.

## Provision a clean salon

Run from the repo root:

```bash
npm run provision -- \
  --name "Studio North" \
  --slug studio-north \
  --timezone America/Toronto \
  --owner-email owner@studionorth.com \
  --owner-name "Morgan Lee"
```

PowerShell (one line):

```powershell
npm run provision -- --name "Studio North" --slug studio-north --timezone America/Toronto --owner-email owner@studionorth.com --owner-name "Morgan Lee"
```

Field rules:

- `--name`, `--owner-name`: trimmed, 1–120 characters.
- `--slug`: lowercase letters, numbers, and single hyphens (max 64). Used in the public booking URL `/book/<slug>`. Input is lowercased and trimmed; it must be unique.
- `--timezone`: a valid IANA zone such as `America/New_York`, `Europe/London`, or `Asia/Tokyo`. Shorthands such as `local`/`system` are rejected.
- `--owner-email`: trimmed, lowercased, unique across all tenants.
- `--owner-password` is **not** a CLI flag. To supply your own password, set `PROVISION_OWNER_PASSWORD` in the environment (at least 12 characters and at most 72 bytes). Otherwise the script generates a 144-bit random password and prints it **once**; only its bcrypt hash is stored.

On a successful create the script prints the database target (host/database only, never credentials), the created business and owner, the generated password once, and the staff and public URLs:

```text
Provisioning tenant on remote database ep-xxx.neon.tech/slotly_db.
Created business "Studio North" (studio-north) in America/Toronto.
Created OWNER Morgan Lee <owner@studionorth.com>.

Generated owner password (shown once, not stored):
  <24-character-password>
Hand this to the owner over a secure channel.

Staff sign-in: https://your-app.example/login
Public booking page: https://your-app.example/book/studio-north
```

Copy the password immediately; it is not recoverable from the database. If it is lost or needs rotation, see [Rotate the owner password](#rotate-the-owner-password).

## Optional demo starter catalogue

Add `--demo` to a **new** tenant to create sample setup data so the booking page has something to show immediately:

- 5 services (Haircut, Beard Trim, Color, Kids Cut, Blowout)
- 3 stylists (Maya, Jordan, Alex), all linked to all services
- Monday–Friday 09:00–16:00 weekly availability for each stylist

It does **not** create customers, bookings, time off, email outbox rows, or stylist login accounts. Demo bookings remain exclusive to the disposable local/demo seed.

```bash
npm run provision -- --name "Demo Salon" --slug demo-salon --timezone America/New_York --owner-email owner@demo.test --owner-name "Demo Owner" --demo
```

Safety rules for `--demo`:

- Local databases: allowed.
- Remote databases: refused unless `PROVISION_ALLOW_REMOTE_DEMO=1` is set for that command. Confirm the target host first; never use demo data for a real production tenant.
- `NODE_ENV=production` or a deployed environment (`VERCEL` set): always refused, even with the confirmation flag.
- The starter catalogue is only applied when the tenant is newly created. Re-running with `--demo` against an existing slug leaves its data untouched. It is never appended to an existing tenant.

## Idempotency and conflicts

Re-running the exact same command is safe and exits successfully:

- Existing matching business + owner: no changes; no password is regenerated or printed.
- Slug exists with different name or timezone: refused with a conflict; nothing changes.
- Owner email already belongs to another account, or the business already has a different `OWNER`: refused with a conflict.
- A business exists with the same slug but no owner (for example, after manual repair): the command creates the missing `OWNER` without touching catalogue data.
- `--reset-owner-password` on a missing tenant/owner: refused; nothing changes.

## Rotate the owner password

If the owner loses the generated password, rotate it explicitly. This replaces the bcrypt hash and increments `sessionVersion`, revoking the owner's existing sessions:

```bash
npm run provision -- \
  --name "Studio North" \
  --slug studio-north \
  --timezone America/Toronto \
  --owner-email owner@studionorth.com \
  --owner-name "Morgan Lee" \
  --reset-owner-password
```

Set `PROVISION_OWNER_PASSWORD` for a specific password, or leave it unset to generate and print a new one once. The name and timezone must match the existing tenant.

## Handover checklist

1. Copy the one-time password before closing the terminal output.
2. Send the owner, over a secure channel (not the same chat/email as the DB credentials):
   - staff sign-in URL: `<SITE_URL>/login`
   - their email and the one-time password
   - public booking URL: `<SITE_URL>/book/<slug>`
3. Ask the owner to sign in and confirm the business name and timezone appear correctly on the dashboard.
4. Have the owner add or adjust services, stylists, weekly availability, and time off in the dashboard.
5. Verify the public booking page loads for that slug and shows the expected services/stylists (or a clear empty state until the owner adds them).
6. Never run `npx prisma db seed` / `npm run db:seed` against this real tenant.

## Safety summary

| Action | Local DB | Remote DB | `NODE_ENV=production` / deployed |
|---|---|---|---|
| Provision tenant + owner | Allowed | Allowed (prints target host/db) | Allowed on remote target (operator action) |
| `--demo` starter catalogue | Allowed | Refused unless `PROVISION_ALLOW_REMOTE_DEMO=1` | Always refused |
| `--reset-owner-password` | Allowed | Allowed (explicit flag, bumps `sessionVersion`) | Allowed on remote target |
| `prisma db seed` | Allowed (wipes all rows) | Requires `SEED_ALLOW_DESTRUCTIVE=1` | Always refused |

The script never prints `DATABASE_URL` credentials. If `DATABASE_URL` is missing, the target is unparseable, or the demo guard rejects it, the command exits non-zero before touching the database.

## Troubleshooting

- **`DATABASE_URL is not set`** — add it to `.env` or pass it in the shell for that command. Do not commit it.
- **`Email ... already belongs to another account`** — each staff email is globally unique. Use a different owner email or inspect the existing user before proceeding.
- **`Slug ... already exists as ...`** — choose another slug, or re-run with the existing name/timezone if you meant to check an existing tenant.
- **`not a valid IANA time zone`** — pass a region/city zone from the IANA database, e.g. `America/Los_Angeles`; avoid abbreviations like `EST` or offsets.
- **`Refusing to apply demo configuration...`** — omit `--demo` for a real tenant, or use a local/disposable database for demos.
- **Connection or migration errors** — confirm `DATABASE_URL`/`DATABASE_URL_UNPOOLED` and run `npx prisma migrate deploy`, then retry. Provisioning only writes new rows; it does not reset the schema.
