import { prisma } from '@/lib/db';
import type { SessionUser } from '@/lib/auth';

/**
 * Tenant context for server-side data access.
 *
 * Every tenant-owned read or write resolves its `businessId` here: staff
 * requests from the signed session, public requests from the URL slug. Request
 * bodies never carry a tenant id.
 */
export type TenantScope = Readonly<{ businessId: string }>;

export type TenantBusiness = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
};

export function tenantScope(
  session: Pick<SessionUser, 'businessId'>,
): TenantScope {
  if (!session.businessId) {
    throw new Error('Session is missing a business');
  }
  return { businessId: session.businessId };
}

export function tenantId(session: Pick<SessionUser, 'businessId'>): string {
  return tenantScope(session).businessId;
}

export async function findTenantBySlug(
  slug: string,
): Promise<TenantBusiness | null> {
  return prisma.business.findUnique({
    where: { slug },
    select: { id: true, name: true, slug: true, timezone: true },
  });
}
