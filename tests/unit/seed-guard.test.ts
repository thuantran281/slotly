import { describe, expect, it } from 'vitest';
import {
  checkSeedTarget,
  describeDatabaseTarget,
} from '../../src/lib/seed-guard';

const remote =
  'postgresql://user:secret@ep-cool-branch.neon.tech/slotly?sslmode=require';
const local = 'postgresql://user:secret@localhost:5432/slotly';

describe('describeDatabaseTarget', () => {
  it('shows host, port, and database without credentials', () => {
    const target = describeDatabaseTarget(remote);
    expect(target).toBe('ep-cool-branch.neon.tech/slotly');
    expect(target).not.toContain('secret');
    expect(target).not.toContain('user');
  });

  it('does not throw on an unparseable URL', () => {
    expect(describeDatabaseTarget('not a url')).toBe(
      '(unparseable DATABASE_URL)',
    );
  });
});

describe('checkSeedTarget', () => {
  it('refuses when DATABASE_URL is missing', () => {
    expect(checkSeedTarget({ databaseUrl: undefined }).allowed).toBe(false);
  });

  it('allows a local database without a flag', () => {
    const decision = checkSeedTarget({ databaseUrl: local });
    expect(decision.allowed).toBe(true);
    expect(decision.target).toBe('localhost:5432/slotly');
  });

  it('treats loopback addresses as local', () => {
    expect(
      checkSeedTarget({ databaseUrl: 'postgresql://u:p@127.0.0.1:5432/db' })
        .allowed,
    ).toBe(true);
    expect(
      checkSeedTarget({ databaseUrl: 'postgresql://u:p@[::1]:5432/db' })
        .allowed,
    ).toBe(true);
  });

  it('refuses a deployed environment even with flags', () => {
    const decision = checkSeedTarget({
      databaseUrl: remote,
      deployed: true,
      allowDestructive: '1',
    });
    expect(decision.allowed).toBe(false);
    expect(decision.message).toContain('deployed');
  });

  it('blocks a remote database by default', () => {
    const decision = checkSeedTarget({ databaseUrl: remote });
    expect(decision.allowed).toBe(false);
    expect(decision.message).toContain('SEED_ALLOW_DESTRUCTIVE=1');
    expect(decision.message).toContain('ep-cool-branch.neon.tech');
  });

  it('never prints the password when refusing', () => {
    const decision = checkSeedTarget({ databaseUrl: remote });
    expect(decision.message).not.toContain('secret');
  });

  it('allows a remote database when explicitly confirmed', () => {
    expect(
      checkSeedTarget({ databaseUrl: remote, allowDestructive: '1' }).allowed,
    ).toBe(true);
    expect(
      checkSeedTarget({ databaseUrl: remote, allowDestructive: 'true' })
        .allowed,
    ).toBe(true);
  });

  it('still refuses production even with localhost and a flag', () => {
    const decision = checkSeedTarget({
      databaseUrl: local,
      nodeEnv: 'production',
      allowDestructive: '1',
    });
    expect(decision.allowed).toBe(false);
    expect(decision.message).toContain('NODE_ENV=production');
  });

  it('treats an unparseable URL as remote', () => {
    expect(checkSeedTarget({ databaseUrl: 'not a url' }).allowed).toBe(false);
  });
});
