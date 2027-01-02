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
  const serviceId = new URL(request.url).searchParams.get('serviceId');

  const tenant = await findTenantBySlug(slug);
  if (!tenant) {
    return Response.json(
      { error: 'Business not found' },
      { status: 404, headers: noStoreHeaders() },
    );
  }

  const limited = await enforcePublicReadLimit(tenant.id, request);
  if (!limited.allowed) return rateLimitedResponse(limited);

  const stylists = await withTenant(tenant.id, (tx) =>
    tx.stylist.findMany({
      where: {
        businessId: tenant.id,
        isActive: true,
        ...(serviceId
          ? {
              services: {
                some: {
                  serviceId,
                  service: { isActive: true, businessId: tenant.id },
                },
              },
            }
          : {}),
      },
      select: { id: true, name: true, color: true },
      orderBy: { name: 'asc' },
    }),
  );

  return Response.json({ stylists }, { headers: noStoreHeaders() });
}
