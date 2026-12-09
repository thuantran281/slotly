import { prisma } from '@/lib/db';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  const business = await prisma.business.findUnique({
    where: { slug },
    select: {
      timezone: true,
      services: {
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          durationMin: true,
          bufferAfterMin: true,
          priceCents: true,
        },
        orderBy: { name: 'asc' },
      },
    },
  });

  if (!business) {
    return Response.json({ error: 'Business not found' }, { status: 404 });
  }

  return Response.json({
    services: business.services,
    timezone: business.timezone,
  });
}
