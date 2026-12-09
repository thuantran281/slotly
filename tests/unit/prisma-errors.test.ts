import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { isNoOverlapError } from '@/server/prisma-errors';

function unknownRequestError(message: string) {
  return new Prisma.PrismaClientUnknownRequestError(message, {
    clientVersion: 'test',
  });
}

function knownRequestError(code: string, message = 'constraint failed') {
  return new Prisma.PrismaClientKnownRequestError(message, {
    code,
    clientVersion: 'test',
  });
}

describe('isNoOverlapError', () => {
  it('detects the exclusion violation on an unknown request error', () => {
    expect(
      isNoOverlapError(
        unknownRequestError(
          'PostgresError { code: "23P01", message: "conflicting key value violates exclusion constraint \\"no_overlap\\"" }',
        ),
      ),
    ).toBe(true);
  });

  it('detects known constraint and transaction conflict codes', () => {
    expect(isNoOverlapError(knownRequestError('P2004'))).toBe(true);
    expect(isNoOverlapError(knownRequestError('P2034'))).toBe(true);
  });

  it('ignores unrelated errors', () => {
    expect(isNoOverlapError(new Error('boom'))).toBe(false);
    expect(
      isNoOverlapError(knownRequestError('P2025', 'record not found')),
    ).toBe(false);
    expect(
      isNoOverlapError(
        unknownRequestError('Error occurred during query execution'),
      ),
    ).toBe(false);
  });
});
