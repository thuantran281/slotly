import { describe, expect, it } from 'vitest';
import { noStoreHeaders } from '../../src/server/api-response';

describe('noStoreHeaders', () => {
  it('always disables caching', () => {
    expect(noStoreHeaders()).toEqual({ 'Cache-Control': 'no-store' });
  });

  it('adds noindex for token/PII responses when private', () => {
    expect(noStoreHeaders({ private: true })).toEqual({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    });
  });
});
