import { describe, expect, it } from 'vitest';
import { safeNextPath } from '../../src/lib/redirect';

describe('safeNextPath', () => {
  it('accepts same-origin relative paths', () => {
    expect(safeNextPath('/dashboard')).toBe('/dashboard');
    expect(safeNextPath('/dashboard?tab=week')).toBe('/dashboard?tab=week');
    expect(safeNextPath('/b/token-123')).toBe('/b/token-123');
  });

  it('falls back to the dashboard for missing or external targets', () => {
    expect(safeNextPath(null)).toBe('/dashboard');
    expect(safeNextPath('')).toBe('/dashboard');
    expect(safeNextPath('https://evil.example/phish')).toBe('/dashboard');
    expect(safeNextPath('//evil.example/phish')).toBe('/dashboard');
    expect(safeNextPath('/\\evil.example/phish')).toBe('/dashboard');
    expect(safeNextPath('javascript:alert(1)')).toBe('/dashboard');
  });

  it('rejects control characters and backslashes', () => {
    expect(safeNextPath('/dashboard\r\nLocation: https://evil.example')).toBe(
      '/dashboard',
    );
    expect(safeNextPath('/dashboard\u0000')).toBe('/dashboard');
    expect(safeNextPath('/\\evil')).toBe('/dashboard');
  });
});
