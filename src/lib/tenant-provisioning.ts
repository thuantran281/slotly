import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import { describeDatabaseTarget, isLocalDatabaseUrl } from './seed-guard';
import { isValidTimeZone } from './timezone';

/**
 * Operator-facing tenant provisioning rules and safety guards.
 *
 * Provisioning is intentionally non-destructive: it creates a Business and its
 * first OWNER, optionally with a starter catalogue for demonstrations. It never
 * deletes rows and never seeds customers or bookings. The destructive `prisma
 * db seed` path remains separate and guarded by `seed-guard.ts`.
 */

export const MIN_OWNER_PASSWORD_LENGTH = 12;
/** bcrypt only consumes the first 72 bytes of a password. */
export const MAX_OWNER_PASSWORD_BYTES = 72;
export const GENERATED_PASSWORD_BYTES = 18;
export const MAX_SLUG_LENGTH = 64;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const DEMO_SERVICES = [
  { name: 'Haircut', durationMin: 30, bufferAfterMin: 10, priceCents: 3500 },
  { name: 'Beard Trim', durationMin: 15, bufferAfterMin: 5, priceCents: 2000 },
  { name: 'Color', durationMin: 90, bufferAfterMin: 15, priceCents: 12000 },
  { name: 'Kids Cut', durationMin: 20, bufferAfterMin: 5, priceCents: 2500 },
  { name: 'Blowout', durationMin: 45, bufferAfterMin: 10, priceCents: 5000 },
] as const;

export const DEMO_STYLISTS = [
  { name: 'Maya', color: '#e11d48' },
  { name: 'Jordan', color: '#2563eb' },
  { name: 'Alex', color: '#059669' },
] as const;

export const DEMO_OPEN_TIME = '09:00';
export const DEMO_CLOSE_TIME = '16:00';
export const DEMO_WEEKDAYS = [1, 2, 3, 4, 5] as const;

const ownerEmailSchema = z.string().trim().toLowerCase().email().max(320);

export const PROVISION_USAGE = `Usage: npm run provision -- --name <business name> --slug <slug> --timezone <IANA zone> --owner-email <email> --owner-name <name> [options]

Options:
  --demo                  Add a starter catalogue (services, stylists, weekly
                          hours) to a newly created tenant. Never creates
                          customers, bookings, or extra staff accounts.
  --reset-owner-password  Generate a new password for an existing OWNER and
                          revoke their existing sessions.
  -h, --help              Show this help.

Environment:
  DATABASE_URL                 Target Postgres database (required).
  PROVISION_OWNER_PASSWORD     Optional owner password (min ${MIN_OWNER_PASSWORD_LENGTH} chars).
                               If omitted, a secure password is generated and
                               printed once.
  PROVISION_ALLOW_REMOTE_DEMO  Set to 1 to allow --demo on a non-local database.
                               Never allowed with NODE_ENV=production or VERCEL.`;

export function normalizeSlug(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Luxon accepts shorthands such as `local` and `system`, so also require the
 * runtime Intl implementation to recognize the zone as an IANA identifier.
 */
export function isValidIanaTimeZone(timezone: string): boolean {
  const trimmed = timezone.trim();
  if (!trimmed || trimmed !== timezone) return false;
  const lowered = trimmed.toLowerCase();
  if (lowered === 'local' || lowered === 'system') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
  } catch {
    return false;
  }
  return isValidTimeZone(trimmed);
}

export type ProvisioningInput = {
  name: string;
  slug: string;
  timezone: string;
  ownerEmail: string;
  ownerName: string;
  ownerPassword?: string;
  demo?: boolean;
  resetOwnerPassword?: boolean;
};

export type ValidatedProvisioningInput = {
  name: string;
  slug: string;
  timezone: string;
  ownerEmail: string;
  ownerName: string;
  ownerPassword?: string;
  demo: boolean;
  resetOwnerPassword: boolean;
};

export type ProvisioningValidation =
  | { ok: true; value: ValidatedProvisioningInput }
  | { ok: false; errors: string[] };

export function validateProvisioningInput(
  input: ProvisioningInput,
): ProvisioningValidation {
  const errors: string[] = [];

  const name = (input.name ?? '').trim();
  if (!name) errors.push('Business name is required.');
  else if (name.length > 120)
    errors.push('Business name must be at most 120 characters.');

  const slug = normalizeSlug(input.slug ?? '');
  if (!slug) {
    errors.push('Business slug is required.');
  } else if (slug.length > MAX_SLUG_LENGTH || !SLUG_PATTERN.test(slug)) {
    errors.push(
      `Slug "${slug}" must be lowercase letters, numbers, and single hyphens (max ${MAX_SLUG_LENGTH} characters).`,
    );
  }

  const timezone = (input.timezone ?? '').trim();
  if (!timezone) {
    errors.push('Timezone is required.');
  } else if (!isValidIanaTimeZone(timezone)) {
    errors.push(
      `Timezone "${timezone}" is not a valid IANA time zone (for example America/New_York).`,
    );
  }

  const parsedEmail = ownerEmailSchema.safeParse(input.ownerEmail ?? '');
  if (!parsedEmail.success) {
    errors.push('A valid owner email is required.');
  }

  const ownerName = (input.ownerName ?? '').trim();
  if (!ownerName) errors.push('Owner name is required.');
  else if (ownerName.length > 120)
    errors.push('Owner name must be at most 120 characters.');

  let ownerPassword: string | undefined;
  if (input.ownerPassword !== undefined && input.ownerPassword !== '') {
    ownerPassword = input.ownerPassword;
    if (ownerPassword.length < MIN_OWNER_PASSWORD_LENGTH) {
      errors.push(
        `Owner password must be at least ${MIN_OWNER_PASSWORD_LENGTH} characters.`,
      );
    } else if (
      Buffer.byteLength(ownerPassword, 'utf8') > MAX_OWNER_PASSWORD_BYTES
    ) {
      errors.push(
        `Owner password must be at most ${MAX_OWNER_PASSWORD_BYTES} bytes (bcrypt limit).`,
      );
    }
  }

  if (errors.length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      name,
      slug,
      timezone,
      ownerEmail: parsedEmail.success
        ? parsedEmail.data
        : (input.ownerEmail ?? '').trim().toLowerCase(),
      ownerName,
      ownerPassword,
      demo: Boolean(input.demo),
      resetOwnerPassword: Boolean(input.resetOwnerPassword),
    },
  };
}

export type ProvisionCliArgs = {
  name?: string;
  slug?: string;
  timezone?: string;
  ownerEmail?: string;
  ownerName?: string;
  demo: boolean;
  resetOwnerPassword: boolean;
};

export type ParseProvisionArgsResult =
  | { kind: 'help' }
  | { kind: 'run'; args: ProvisionCliArgs }
  | { kind: 'error'; errors: string[] };

const VALUE_FLAGS = {
  '--name': 'name',
  '--slug': 'slug',
  '--timezone': 'timezone',
  '--owner-email': 'ownerEmail',
  '--owner-name': 'ownerName',
} as const;

export function parseProvisionArgs(argv: string[]): ParseProvisionArgsResult {
  const args: ProvisionCliArgs = { demo: false, resetOwnerPassword: false };
  const errors: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') return { kind: 'help' };
    if (raw === '--demo') {
      args.demo = true;
      continue;
    }
    if (raw === '--reset-owner-password') {
      args.resetOwnerPassword = true;
      continue;
    }

    let flag = raw;
    let inlineValue: string | undefined;
    const equals = raw.indexOf('=');
    if (raw.startsWith('--') && equals !== -1) {
      flag = raw.slice(0, equals);
      inlineValue = raw.slice(equals + 1);
    }

    const key = VALUE_FLAGS[flag as keyof typeof VALUE_FLAGS];
    if (key) {
      let value = inlineValue;
      if (value === undefined) {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          errors.push(`Missing value for ${flag}.`);
          continue;
        }
        value = next;
        i += 1;
      }
      if (value.length === 0) {
        errors.push(`Missing value for ${flag}.`);
        continue;
      }
      args[key] = value;
      continue;
    }

    errors.push(`Unknown argument: ${raw}`);
  }

  if (errors.length > 0) return { kind: 'error', errors };
  return { kind: 'run', args };
}

/** 144 bits of randomness, URL-safe, printed once when created. */
export function generateOwnerPassword(): string {
  return randomBytes(GENERATED_PASSWORD_BYTES).toString('base64url');
}

function isConfirmed(value: string | undefined): boolean {
  if (!value) return false;
  return ['1', 'true'].includes(value.trim().toLowerCase());
}

export type ProvisioningTargetDecision =
  | { allowed: true; target: string; remote: boolean; message: string }
  | { allowed: false; target: string; message: string };

/**
 * Provisioning creates rows, so it is allowed on a remote database (that is
 * how a real tenant is created). The optional demo catalogue is treated as a
 * destructive-ish convenience: on a remote target it requires the explicit
 * `PROVISION_ALLOW_REMOTE_DEMO=1` acknowledgement and is always refused for
 * production or deployed environments.
 */
export function checkProvisioningTarget(input: {
  databaseUrl: string | undefined;
  nodeEnv?: string;
  deployed?: boolean;
  demo?: boolean;
  allowRemoteDemo?: string;
}): ProvisioningTargetDecision {
  if (!input.databaseUrl) {
    return {
      allowed: false,
      target: '(unset)',
      message: 'Refusing to provision: DATABASE_URL is not set.',
    };
  }

  const target = describeDatabaseTarget(input.databaseUrl);
  const remote = !isLocalDatabaseUrl(input.databaseUrl);

  if (input.demo) {
    if (input.nodeEnv === 'production') {
      return {
        allowed: false,
        target,
        message: `Refusing to apply demo configuration with NODE_ENV=production (target: ${target}).`,
      };
    }
    if (input.deployed) {
      return {
        allowed: false,
        target,
        message: `Refusing to apply demo configuration in a deployed environment (target: ${target}).`,
      };
    }
    if (remote && !isConfirmed(input.allowRemoteDemo)) {
      return {
        allowed: false,
        target,
        message: [
          `Refusing to apply demo configuration to remote database ${target}.`,
          'Point DATABASE_URL at a local disposable database, or re-run with',
          'PROVISION_ALLOW_REMOTE_DEMO=1 if you are sure (never for a production tenant).',
        ].join(' '),
      };
    }
  }

  const label = remote ? 'remote' : 'local';
  const demoNote = input.demo ? ' with the demo starter catalogue' : '';
  return {
    allowed: true,
    target,
    remote,
    message: `Provisioning tenant on ${label} database ${target}${demoNote}.`,
  };
}
