import { describe, expect, it } from 'vitest';

import {
  MIN_OWNER_PASSWORD_LENGTH,
  checkProvisioningTarget,
  generateOwnerPassword,
  isValidIanaTimeZone,
  parseProvisionArgs,
  validateProvisioningInput,
} from '../../src/lib/tenant-provisioning';

const local = 'postgresql://user:secret@localhost:5432/slotly';
const remote =
  'postgresql://user:secret@ep-cool-branch.neon.tech/slotly?sslmode=require';

const validInput = {
  name: '  Studio North  ',
  slug: '  Studio-North  ',
  timezone: ' America/Toronto ',
  ownerEmail: ' Owner@StudioNorth.Test ',
  ownerName: '  Morgan Lee  ',
};

describe('isValidIanaTimeZone', () => {
  it('accepts IANA zones', () => {
    expect(isValidIanaTimeZone('America/New_York')).toBe(true);
    expect(isValidIanaTimeZone('UTC')).toBe(true);
  });

  it('rejects invalid zones and runtime shorthands', () => {
    expect(isValidIanaTimeZone('Invalid/Zone')).toBe(false);
    expect(isValidIanaTimeZone('local')).toBe(false);
    expect(isValidIanaTimeZone('system')).toBe(false);
    expect(isValidIanaTimeZone('GMT+5')).toBe(false);
    expect(isValidIanaTimeZone('')).toBe(false);
    expect(isValidIanaTimeZone(' America/New_York ')).toBe(false);
  });
});

describe('validateProvisioningInput', () => {
  it('normalizes slug, email, names, timezone, and flags', () => {
    const result = validateProvisioningInput(validInput);
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Studio North',
        slug: 'studio-north',
        timezone: 'America/Toronto',
        ownerEmail: 'owner@studionorth.test',
        ownerName: 'Morgan Lee',
        ownerPassword: undefined,
        demo: false,
        resetOwnerPassword: false,
      },
    });
  });

  it('reports every missing or invalid field', () => {
    const result = validateProvisioningInput({
      name: '   ',
      slug: 'bad--slug',
      timezone: 'local',
      ownerEmail: 'not-an-email',
      ownerName: '',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(5);
      expect(result.errors.join(' ')).toContain('Business name');
      expect(result.errors.join(' ')).toContain('Slug');
      expect(result.errors.join(' ')).toContain('IANA time zone');
      expect(result.errors.join(' ')).toContain('owner email');
      expect(result.errors.join(' ')).toContain('Owner name');
    }
  });

  it('enforces the owner password length and bcrypt byte limit', () => {
    const short = validateProvisioningInput({
      ...validInput,
      ownerPassword: 'x'.repeat(MIN_OWNER_PASSWORD_LENGTH - 1),
    });
    expect(short.ok).toBe(false);
    if (!short.ok) {
      expect(short.errors.join(' ')).toContain(
        `at least ${MIN_OWNER_PASSWORD_LENGTH}`,
      );
    }

    const tooLong = validateProvisioningInput({
      ...validInput,
      ownerPassword: 'x'.repeat(73),
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.errors.join(' ')).toContain('72 bytes');
    }

    const ok = validateProvisioningInput({
      ...validInput,
      ownerPassword: 'correct-horse-battery',
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.ownerPassword).toBe('correct-horse-battery');
    }
  });
});

describe('parseProvisionArgs', () => {
  it('parses value flags, equals syntax, and booleans', () => {
    expect(
      parseProvisionArgs([
        '--name',
        'Studio North',
        '--slug=studio-north',
        '--timezone',
        'America/Toronto',
        '--owner-email',
        'owner@studio.test',
        '--owner-name',
        'Morgan',
        '--demo',
        '--reset-owner-password',
      ]),
    ).toEqual({
      kind: 'run',
      args: {
        name: 'Studio North',
        slug: 'studio-north',
        timezone: 'America/Toronto',
        ownerEmail: 'owner@studio.test',
        ownerName: 'Morgan',
        demo: true,
        resetOwnerPassword: true,
      },
    });
  });

  it('reports missing values and unknown arguments', () => {
    const result = parseProvisionArgs([
      '--name',
      '--slug',
      'studio',
      '--bogus',
    ]);
    expect(result.kind).toBe('error');
    if (result.kind === 'error') {
      expect(result.errors).toContain('Missing value for --name.');
      expect(result.errors).toContain('Unknown argument: --bogus');
    }
  });

  it('handles help', () => {
    expect(parseProvisionArgs(['--help'])).toEqual({ kind: 'help' });
    expect(parseProvisionArgs(['-h'])).toEqual({ kind: 'help' });
  });
});

describe('generateOwnerPassword', () => {
  it('creates a strong URL-safe password per call', () => {
    const first = generateOwnerPassword();
    const second = generateOwnerPassword();
    expect(first).toHaveLength(24);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first).not.toBe(second);
  });
});

describe('checkProvisioningTarget', () => {
  it('refuses when DATABASE_URL is missing', () => {
    expect(checkProvisioningTarget({ databaseUrl: undefined }).allowed).toBe(
      false,
    );
  });

  it('allows local and remote provisioning without the demo flag', () => {
    const localDecision = checkProvisioningTarget({ databaseUrl: local });
    expect(localDecision.allowed).toBe(true);
    if (localDecision.allowed) expect(localDecision.remote).toBe(false);

    const remoteDecision = checkProvisioningTarget({ databaseUrl: remote });
    expect(remoteDecision.allowed).toBe(true);
    if (remoteDecision.allowed) expect(remoteDecision.remote).toBe(true);
    expect(remoteDecision.message).toContain('ep-cool-branch.neon.tech');
    expect(remoteDecision.message).not.toContain('secret');
  });

  it('allows demo data on local databases', () => {
    expect(
      checkProvisioningTarget({ databaseUrl: local, demo: true }).allowed,
    ).toBe(true);
  });

  it('requires explicit confirmation for demo data on remote databases', () => {
    const blocked = checkProvisioningTarget({
      databaseUrl: remote,
      demo: true,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.message).toContain('PROVISION_ALLOW_REMOTE_DEMO=1');
    expect(blocked.message).not.toContain('secret');

    expect(
      checkProvisioningTarget({
        databaseUrl: remote,
        demo: true,
        allowRemoteDemo: '1',
      }).allowed,
    ).toBe(true);
    expect(
      checkProvisioningTarget({
        databaseUrl: remote,
        demo: true,
        allowRemoteDemo: 'true',
      }).allowed,
    ).toBe(true);
  });

  it('always refuses demo data in production and deployed environments', () => {
    const production = checkProvisioningTarget({
      databaseUrl: local,
      demo: true,
      nodeEnv: 'production',
      allowRemoteDemo: '1',
    });
    expect(production.allowed).toBe(false);
    expect(production.message).toContain('NODE_ENV=production');

    const deployed = checkProvisioningTarget({
      databaseUrl: remote,
      demo: true,
      deployed: true,
      allowRemoteDemo: '1',
    });
    expect(deployed.allowed).toBe(false);
    expect(deployed.message).toContain('deployed environment');
  });

  it('treats an unparseable URL as remote for demo data', () => {
    const decision = checkProvisioningTarget({
      databaseUrl: 'not a url',
      demo: true,
    });
    expect(decision.allowed).toBe(false);
  });
});
