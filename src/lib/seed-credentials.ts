import { isLocalDatabaseUrl } from './seed-guard';

export const LOCAL_DEMO_STAFF_PASSWORD = 'password123';
export const MIN_SEED_STAFF_PASSWORD_LENGTH = 8;

export type SeedStaffPasswordDecision =
  { allowed: true; password: string } | { allowed: false; message: string };

/**
 * Chooses the password used for seeded staff accounts. Local demo databases
 * keep the documented `password123` default; every non-local target must
 * supply an explicit password so demo credentials never reach a shared
 * environment.
 */
export function resolveSeedStaffPassword(input: {
  databaseUrl?: string;
  envPassword?: string;
}): SeedStaffPasswordDecision {
  const override = input.envPassword?.trim();
  if (override) {
    if (override.length < MIN_SEED_STAFF_PASSWORD_LENGTH) {
      return {
        allowed: false,
        message: `SEED_STAFF_PASSWORD must be at least ${MIN_SEED_STAFF_PASSWORD_LENGTH} characters.`,
      };
    }
    return { allowed: true, password: override };
  }

  if (input.databaseUrl && isLocalDatabaseUrl(input.databaseUrl)) {
    return { allowed: true, password: LOCAL_DEMO_STAFF_PASSWORD };
  }

  return {
    allowed: false,
    message:
      'SEED_STAFF_PASSWORD is required when seeding a non-local database.',
  };
}
