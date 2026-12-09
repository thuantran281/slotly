import { prisma } from '@/lib/db';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const serviceId = new URL(request.url).searchParams.get('serviceId');

  const business = await prisma.business.findUnique({
    where: { slug },
    select: { id: true },
  });
  if (!business) {
    return Response.json({ error: 'Business not found' }, { status: 404 });
  }

  const stylists = await prisma.stylist.findMany({
    where: {
      businessId: business.id,
      isActive: true,
      ...(serviceId
        ? { services: { some: { serviceId, service: { isActive: true } } } }
        : {}),
    },
    select: { id: true, name: true, color: true },
    orderBy: { name: 'asc' },
  });

  return Response.json({ stylists });
}
