import { describe, expect, it } from 'vitest';
import { parseCspReports } from '../../src/lib/csp-report';

describe('parseCspReports', () => {
  it('parses the legacy csp-report body', () => {
    const [violation] = parseCspReports({
      'csp-report': {
        'document-uri': 'https://slotly.test/dashboard?x=1',
        'violated-directive': 'script-src-elem',
        'effective-directive': 'script-src-elem',
        'blocked-uri': 'https://cdn.example.net/a.js',
        disposition: 'report',
        'script-sample': "alert('customer@example.com')",
      },
    });

    expect(violation).toEqual({
      directive: 'script-src-elem',
      blockedUri: 'https://cdn.example.net/a.js',
      documentPath: '/dashboard',
      disposition: 'report',
    });
    // script-sample can contain page content and is deliberately dropped.
    expect(JSON.stringify(violation)).not.toContain('customer@example.com');
  });

  it('parses a Reporting API batch', () => {
    const violations = parseCspReports([
      {
        type: 'csp-violation',
        body: {
          documentURL: 'https://slotly.test/b/tok_123',
          effectiveDirective: 'img-src',
          blockedURL: 'https://images.example.net/x.png',
          disposition: 'report',
        },
      },
      {
        type: 'csp-violation',
        body: { effectiveDirective: 'style-src' },
      },
    ]);

    expect(violations).toHaveLength(2);
    expect(violations[0].documentPath).toBe('/b/[token]');
    expect(violations[1]).toEqual({
      directive: 'style-src',
      blockedUri: undefined,
      documentPath: undefined,
      disposition: undefined,
    });
  });

  it('parses a single modern report', () => {
    const violations = parseCspReports({
      type: 'csp-violation',
      body: { effectiveDirective: 'connect-src', blockedURL: 'inline' },
    });

    expect(violations).toEqual([
      {
        directive: 'connect-src',
        blockedUri: 'inline',
        documentPath: undefined,
        disposition: undefined,
      },
    ]);
  });

  it('ignores unrelated payloads', () => {
    expect(parseCspReports(null)).toEqual([]);
    expect(parseCspReports({ hello: 'world' })).toEqual([]);
    expect(parseCspReports([{ type: 'deprecation' }])).toEqual([]);
  });

  it('falls back to unknown when the directive is missing', () => {
    expect(parseCspReports({ 'csp-report': {} })[0].directive).toBe('unknown');
  });

  it('caps a batch so one request cannot flood the log', () => {
    const batch = Array.from({ length: 20 }, () => ({
      type: 'csp-violation',
      body: { effectiveDirective: 'script-src' },
    }));
    expect(parseCspReports(batch)).toHaveLength(5);
  });
});
