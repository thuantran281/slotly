import { prisma } from '@/lib/db';
import { assertOwner, requireOwner, type SessionUser } from '@/lib/auth';
import {
  availabilityPutSchema,
  stylistInputSchema,
  stylistPatchSchema,
  stylistServicesSchema,
  timeOffInputSchema,
} from '@/lib/schemas';
import { OwnerCrudError } from '@/server/services';
import { tenantId } from '@/server/tenant';

async function assertStylistInBusiness(
  db: Pick<typeof prisma, 'stylist'>,
  businessId: string,
  stylistId: string,
) {
  const stylist = await db.stylist.findFirst({
    where: { id: stylistId, businessId },
    select: { id: true },
  });
  if (!stylist) throw new OwnerCrudError(404, 'Stylist not found');
}

export async function listStylistsForSession(session: SessionUser) {
  assertOwner(session);
  return prisma.stylist.findMany({
    where: { businessId: tenantId(session) },
    orderBy: { name: 'asc' },
    include: {
      services: { include: { service: { select: { id: true, name: true } } } },
      availability: { orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] },
      timeOff: { orderBy: { startsAt: 'asc' } },
    },
  });
}

export async function listStylists() {
  return listStylistsForSession(await requireOwner());
}

export async function createStylistForSession(
  session: SessionUser,
  input: unknown,
) {
  assertOwner(session);
  const parsed = stylistInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid stylist');
  return prisma.stylist.create({
    data: { businessId: tenantId(session), ...parsed.data },
  });
}

export async function createStylist(input: unknown) {
  return createStylistForSession(await requireOwner(), input);
}

export async function updateStylistForSession(
  session: SessionUser,
  id: string,
  input: unknown,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const parsed = stylistPatchSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid stylist update');
  return prisma.$transaction(async (tx) => {
    const result = await tx.stylist.updateMany({
      where: { id, businessId },
      data: parsed.data,
    });
    if (result.count === 0) {
      throw new OwnerCrudError(404, 'Stylist not found');
    }
    return tx.stylist.findUniqueOrThrow({ where: { id } });
  });
}

export async function updateStylist(id: string, input: unknown) {
  return updateStylistForSession(await requireOwner(), id, input);
}

export async function setStylistServicesForSession(
  session: SessionUser,
  id: string,
  input: unknown,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const parsed = stylistServicesSchema.safeParse(input);
  if (!parsed.success)
    throw new OwnerCrudError(400, 'Invalid service assignment');
  await assertStylistInBusiness(prisma, businessId, id);

  const uniqueIds = [...new Set(parsed.data.serviceIds)];
  const services = await prisma.service.findMany({
    where: { businessId, id: { in: uniqueIds } },
    select: { id: true },
  });
  if (services.length !== uniqueIds.length)
    throw new OwnerCrudError(404, 'Service not found');

  await prisma.$transaction(async (tx) => {
    await assertStylistInBusiness(tx, businessId, id);
    await tx.stylistService.deleteMany({
      where: { stylistId: id, stylist: { businessId } },
    });
    if (uniqueIds.length) {
      await tx.stylistService.createMany({
        data: uniqueIds.map((serviceId) => ({ stylistId: id, serviceId })),
      });
    }
  });
  return { stylistId: id, serviceIds: uniqueIds };
}

export async function setStylistServices(id: string, input: unknown) {
  return setStylistServicesForSession(await requireOwner(), id, input);
}

export async function replaceAvailabilityForSession(
  session: SessionUser,
  id: string,
  input: unknown,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const parsed = availabilityPutSchema.safeParse(input);
  if (!parsed.success)
    throw new OwnerCrudError(400, 'Invalid availability rules');
  await assertStylistInBusiness(prisma, businessId, id);

  // Dedupe exact duplicates
  const seen = new Set<string>();
  const rules = parsed.data.rules.filter((r) => {
    const k = `${r.weekday}|${r.startTime}|${r.endTime}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  await prisma.$transaction(async (tx) => {
    await assertStylistInBusiness(tx, businessId, id);
    await tx.availabilityRule.deleteMany({
      where: { stylistId: id, stylist: { businessId } },
    });
    if (rules.length) {
      await tx.availabilityRule.createMany({
        data: rules.map((r) => ({ stylistId: id, ...r })),
      });
    }
  });
  return { stylistId: id, rules };
}

export async function replaceAvailability(id: string, input: unknown) {
  return replaceAvailabilityForSession(await requireOwner(), id, input);
}

export async function createTimeOffForSession(
  session: SessionUser,
  id: string,
  input: unknown,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const parsed = timeOffInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid time off');
  await assertStylistInBusiness(prisma, businessId, id);
  return prisma.timeOff.create({
    data: {
      stylistId: id,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      reason: parsed.data.reason,
    },
  });
}

export async function createTimeOff(id: string, input: unknown) {
  return createTimeOffForSession(await requireOwner(), id, input);
}

export async function deleteTimeOffForSession(
  session: SessionUser,
  stylistId: string,
  timeOffId: string,
) {
  assertOwner(session);
  const businessId = tenantId(session);
  const existing = await prisma.timeOff.findFirst({
    where: {
      id: timeOffId,
      stylistId,
      stylist: { businessId },
    },
    select: { id: true },
  });
  if (!existing) throw new OwnerCrudError(404, 'Time off not found');
  await prisma.timeOff.deleteMany({
    where: {
      id: timeOffId,
      stylistId,
      stylist: { businessId },
    },
  });
  return { id: timeOffId, deleted: true };
}

export async function deleteTimeOff(stylistId: string, timeOffId: string) {
  return deleteTimeOffForSession(await requireOwner(), stylistId, timeOffId);
}
