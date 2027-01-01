import { availabilityQuerySchema } from '@/lib/schemas';
import { getAvailability } from '@/server/availability';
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
      { error: 'Not found' },
      { status: 404, headers: noStoreHeaders() },
    );
  }

  const limited = await enforcePublicReadLimit(tenant.id, request);
  if (!limited.allowed) return rateLimitedResponse(limited);

  const query = new URL(request.url).searchParams;

  const parsed = availabilityQuerySchema.safeParse({
    stylistId: query.get('stylistId'),
    serviceId: query.get('serviceId'),
    from: query.get('from'),
    to: query.get('to'),
    tz: query.get('tz') ?? undefined,
  });

  if (!parsed.success) {
    return Response.json(
      { error: 'Invalid query', details: parsed.error.flatten() },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  const result = await getAvailability({ slug, ...parsed.data });
  if (!result) {
    return Response.json(
      { error: 'Not found' },
      { status: 404, headers: noStoreHeaders() },
    );
  }

  return Response.json(result, { headers: noStoreHeaders() });
}
