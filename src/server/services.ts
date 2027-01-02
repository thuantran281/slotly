import { withTenant } from '@/lib/db';
import { assertOwner, requireOwner, type SessionUser } from '@/lib/auth';
import { serviceInputSchema, servicePatchSchema } from '@/lib/schemas';
import { tenantId } from '@/server/tenant';

export class OwnerCrudError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function listServicesForSession(session: SessionUser) {
  assertOwner(session);
  return withTenant(tenantId(session), (tx) =>
    tx.service.findMany({
      where: { businessId: tenantId(session) },
      orderBy: { name: 'asc' },
    }),
  );
}

export async function listServices() {
  return listServicesForSession(await requireOwner());
}

export async function createServiceForSession(
  session: SessionUser,
  input: unknown,
) {
  assertOwner(session);
  const parsed = serviceInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid service');
  return withTenant(tenantId(session), (tx) =>
    tx.service.create({
      data: { businessId: tenantId(session), ...parsed.data },
    }),
  );
}

export async function createService(input: unknown) {
  return createServiceForSession(await requireOwner(), input);
}

export async function updateServiceForSession(
  session: SessionUser,
  id: string,
  input: unknown,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const parsed = servicePatchSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid service update');
  return withTenant(businessId, async (tx) => {
    const result = await tx.service.updateMany({
      where: { id, businessId },
      data: parsed.data,
    });
    if (result.count === 0) {
      throw new OwnerCrudError(404, 'Service not found');
    }
    return tx.service.findUniqueOrThrow({ where: { id } });
  });
}

export async function updateService(id: string, input: unknown) {
  return updateServiceForSession(await requireOwner(), id, input);
}
