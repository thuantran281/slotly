import { describe, expect, it } from 'vitest';
import {
  LOCAL_DEMO_STAFF_PASSWORD,
  resolveSeedStaffPassword,
} from '../../src/lib/seed-credentials';

const local = 'postgresql://user:secret@localhost:5432/slotly';
const remote =
  'postgresql://user:secret@ep-cool-branch.neon.tech/slotly?sslmode=require';

describe('resolveSeedStaffPassword', () => {
  it('uses the local demo default for local databases', () => {
    expect(resolveSeedStaffPassword({ databaseUrl: local })).toEqual({
      allowed: true,
      password: LOCAL_DEMO_STAFF_PASSWORD,
    });
  });

  it('requires an explicit password for non-local databases', () => {
    const decision = resolveSeedStaffPassword({ databaseUrl: remote });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.message).toContain('SEED_STAFF_PASSWORD');
    }
  });

  it('rejects a short override even on a local database', () => {
    const decision = resolveSeedStaffPassword({
      databaseUrl: local,
      envPassword: 'short',
    });
    expect(decision.allowed).toBe(false);
    if (!decision.allowed) {
      expect(decision.message).toContain('at least 8');
    }
  });

  it('accepts a supplied password for non-local seeding', () => {
    expect(
      resolveSeedStaffPassword({
        databaseUrl: remote,
        envPassword: '  stronger-secret  ',
      }),
    ).toEqual({ allowed: true, password: 'stronger-secret' });
  });
});
