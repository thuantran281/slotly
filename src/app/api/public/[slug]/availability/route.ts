import { availabilityQuerySchema } from '@/lib/schemas';
import { getAvailability } from '@/server/availability';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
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
      { status: 400 },
    );
  }

  const result = await getAvailability({ slug, ...parsed.data });
  if (!result) {
    return Response.json({ error: 'Not found' }, { status: 404 });
  }

  return Response.json(result);
}
