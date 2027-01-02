import { withTenant } from '@/lib/db';
import { findTenantBySlug } from '@/server/tenant';
import {
  enforcePublicReadLimit,
  rateLimitedResponse,
} from '@/server/rate-limit';
import { noStoreHeaders } from '@/server/api-response';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const tenant = await findTenantBySlug(slug);
  if (!tenant) {
    return Response.json(
      { error: 'Business not found' },
      { status: 404, headers: noStoreHeaders() },
    );
  }

  const limited = await enforcePublicReadLimit(tenant.id, request);
  if (!limited.allowed) return rateLimitedResponse(limited);

  const services = await withTenant(tenant.id, (tx) =>
    tx.service.findMany({
      where: { businessId: tenant.id, isActive: true },
      select: {
        id: true,
        name: true,
        durationMin: true,
        bufferAfterMin: true,
        priceCents: true,
      },
      orderBy: { name: 'asc' },
    }),
  );

  return Response.json(
    {
      business: { name: tenant.name, slug: tenant.slug },
      services,
      timezone: tenant.timezone,
    },
    { headers: noStoreHeaders() },
  );
}
