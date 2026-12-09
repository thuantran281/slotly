import { Prisma } from '@prisma/client';

/**
 * Detects the `no_overlap` btree_gist exclusion violation.
 *
 * Prisma 6 surfaces a Postgres exclusion violation as a
 * `PrismaClientUnknownRequestError` with SQLSTATE `23P01` embedded in the
 * message, not as a known request error, so match the payload rather than only
 * the error class.
 */
export function isNoOverlapError(error: unknown): boolean {
  const isKnown = error instanceof Prisma.PrismaClientKnownRequestError;
  const isUnknown = error instanceof Prisma.PrismaClientUnknownRequestError;
  if (!isKnown && !isUnknown) return false;

  if (isKnown) {
    if (error.code === 'P2004' || error.code === 'P2034') return true;
  }

  const meta = JSON.stringify(isKnown ? (error.meta ?? '') : '').toLowerCase();
  const message = error.message.toLowerCase();

  return (
    meta.includes('no_overlap') ||
    meta.includes('23p01') ||
    message.includes('no_overlap') ||
    message.includes('23p01') ||
    message.includes('exclusion constraint') ||
    message.includes('exclusion')
  );
}
