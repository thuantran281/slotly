import { describe, expect, it } from 'vitest';
import {
  buildErrorReport,
  describeError,
  sanitizeMessage,
  scrubPath,
} from '../../src/lib/error-report';

describe('scrubPath', () => {
  it('drops the query string and fragment', () => {
    expect(scrubPath('/dashboard?x=1#top')).toBe('/dashboard');
  });

  it('replaces the manage token', () => {
    expect(scrubPath('/b/tok_123?ref=x')).toBe('/b/[token]');
    expect(scrubPath('/api/public/bookings/tok_123/cancel')).toBe(
      '/api/public/bookings/[token]/cancel',
    );
  });

  it('leaves ordinary paths alone', () => {
    expect(scrubPath('/book/fade-and-co')).toBe('/book/fade-and-co');
  });
});

describe('sanitizeMessage', () => {
  it('redacts email addresses', () => {
    expect(sanitizeMessage('failed for maya@example.com')).toBe(
      'failed for [email]',
    );
  });

  it('collapses whitespace and control characters', () => {
    expect(sanitizeMessage('line one\n\tline\u0000two')).toBe(
      'line one line two',
    );
  });

  it('truncates to the requested length', () => {
    expect(sanitizeMessage('x'.repeat(80), 10)).toHaveLength(10);
  });
});

describe('describeError', () => {
  it('keeps the digest from an Error', () => {
    const error = Object.assign(new Error('boom'), { digest: 'digest-1' });
    expect(describeError(error)).toEqual({
      message: 'boom',
      digest: 'digest-1',
    });
  });

  it('accepts a plain string', () => {
    expect(describeError('nope').message).toBe('nope');
  });

  it('survives an unserialisable value', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(describeError(circular).message).toBe('[object Object]');
  });
});

describe('buildErrorReport', () => {
  const now = new Date('2026-12-01T10:00:00.000Z');

  it('produces a structured, timestamped report', () => {
    const report = buildErrorReport({
      source: 'booking:confirmation-email',
      error: new Error('resend said no'),
      method: 'post',
      path: '/b/tok_123',
      detail: 'booking b_1',
      now,
    });

    expect(report).toMatchObject({
      at: '2026-12-01T10:00:00.000Z',
      level: 'error',
      source: 'booking:confirmation-email',
      message: 'resend said no',
      method: 'POST',
      path: '/b/[token]',
      detail: 'booking b_1',
    });
  });

  it('redacts customer identities from every text field', () => {
    const report = buildErrorReport({
      source: 'signup for maya@example.com',
      message: 'could not reach jordan@example.com',
      detail: 'recipient alex@example.com',
      now,
    });

    expect(JSON.stringify(report)).not.toContain('example.com');
    expect(report.message).toBe('could not reach [email]');
  });

  it('falls back to a message for unknown errors', () => {
    expect(
      buildErrorReport({ source: 'x', error: undefined, now }).message,
    ).toBe('Unknown error');
  });

  it('omits absent optional fields entirely', () => {
    const report = buildErrorReport({ source: 'x', message: 'y', now });
    expect(report).not.toHaveProperty('path');
    expect(report).not.toHaveProperty('method');
    expect(report).not.toHaveProperty('digest');
  });
});
