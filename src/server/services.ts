import { prisma } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import { serviceInputSchema, servicePatchSchema } from '@/lib/schemas';

export class OwnerCrudError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function listServices() {
  const session = await requireOwner();
  return prisma.service.findMany({
    where: { businessId: session.businessId },
    orderBy: { name: 'asc' },
  });
}

export async function createService(input: unknown) {
  const session = await requireOwner();
  const parsed = serviceInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid service');
  return prisma.service.create({
    data: { businessId: session.businessId, ...parsed.data },
  });
}

export async function updateService(id: string, input: unknown) {
  const session = await requireOwner();
  const parsed = servicePatchSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid service update');
  const existing = await prisma.service.findFirst({
    where: { id, businessId: session.businessId },
    select: { id: true },
  });
  if (!existing) throw new OwnerCrudError(404, 'Service not found');
  return prisma.service.update({ where: { id }, data: parsed.data });
}
