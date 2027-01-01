import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const loginSource = readFileSync(
  fileURLToPath(new URL('../../src/app/login/login-form.tsx', import.meta.url)),
  'utf8',
);

describe('login page', () => {
  it('does not expose demo credentials or hints', () => {
    expect(loginSource).not.toContain('password123');
    expect(loginSource).not.toContain('owner@fadeandco.test');
    expect(loginSource).not.toMatch(/demo owner/i);
    expect(loginSource).not.toMatch(/demo/i);
  });
});
