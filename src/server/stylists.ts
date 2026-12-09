import { prisma } from '@/lib/db';
import { requireOwner } from '@/lib/auth';
import {
  availabilityPutSchema,
  stylistInputSchema,
  stylistPatchSchema,
  stylistServicesSchema,
  timeOffInputSchema,
} from '@/lib/schemas';
import { OwnerCrudError } from '@/server/services';

async function assertStylistInBusiness(businessId: string, stylistId: string) {
  const stylist = await prisma.stylist.findFirst({
    where: { id: stylistId, businessId },
    select: { id: true },
  });
  if (!stylist) throw new OwnerCrudError(404, 'Stylist not found');
}

export async function listStylists() {
  const session = await requireOwner();
  return prisma.stylist.findMany({
    where: { businessId: session.businessId },
    orderBy: { name: 'asc' },
    include: {
      services: { include: { service: { select: { id: true, name: true } } } },
      availability: { orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }] },
      timeOff: { orderBy: { startsAt: 'asc' } },
    },
  });
}

export async function createStylist(input: unknown) {
  const session = await requireOwner();
  const parsed = stylistInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid stylist');
  return prisma.stylist.create({
    data: { businessId: session.businessId, ...parsed.data },
  });
}

export async function updateStylist(id: string, input: unknown) {
  const session = await requireOwner();
  const parsed = stylistPatchSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid stylist update');
  await assertStylistInBusiness(session.businessId, id);
  return prisma.stylist.update({ where: { id }, data: parsed.data });
}

export async function setStylistServices(id: string, input: unknown) {
  const session = await requireOwner();
  const parsed = stylistServicesSchema.safeParse(input);
  if (!parsed.success)
    throw new OwnerCrudError(400, 'Invalid service assignment');
  await assertStylistInBusiness(session.businessId, id);

  const uniqueIds = [...new Set(parsed.data.serviceIds)];
  const services = await prisma.service.findMany({
    where: { businessId: session.businessId, id: { in: uniqueIds } },
    select: { id: true },
  });
  if (services.length !== uniqueIds.length)
    throw new OwnerCrudError(400, 'Unknown service id');

  await prisma.$transaction([
    prisma.stylistService.deleteMany({ where: { stylistId: id } }),
    ...(uniqueIds.length
      ? [
          prisma.stylistService.createMany({
            data: uniqueIds.map((serviceId) => ({ stylistId: id, serviceId })),
          }),
        ]
      : []),
  ]);
  return { stylistId: id, serviceIds: uniqueIds };
}

export async function replaceAvailability(id: string, input: unknown) {
  const session = await requireOwner();
  const parsed = availabilityPutSchema.safeParse(input);
  if (!parsed.success)
    throw new OwnerCrudError(400, 'Invalid availability rules');
  await assertStylistInBusiness(session.businessId, id);

  // Dedupe exact duplicates
  const seen = new Set<string>();
  const rules = parsed.data.rules.filter((r) => {
    const k = `${r.weekday}|${r.startTime}|${r.endTime}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  await prisma.$transaction([
    prisma.availabilityRule.deleteMany({ where: { stylistId: id } }),
    ...(rules.length
      ? [
          prisma.availabilityRule.createMany({
            data: rules.map((r) => ({ stylistId: id, ...r })),
          }),
        ]
      : []),
  ]);
  return { stylistId: id, rules };
}

export async function createTimeOff(id: string, input: unknown) {
  const session = await requireOwner();
  const parsed = timeOffInputSchema.safeParse(input);
  if (!parsed.success) throw new OwnerCrudError(400, 'Invalid time off');
  await assertStylistInBusiness(session.businessId, id);
  return prisma.timeOff.create({
    data: {
      stylistId: id,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      reason: parsed.data.reason,
    },
  });
}

export async function deleteTimeOff(stylistId: string, timeOffId: string) {
  const session = await requireOwner();
  await assertStylistInBusiness(session.businessId, stylistId);
  const existing = await prisma.timeOff.findFirst({
    where: { id: timeOffId, stylistId },
    select: { id: true },
  });
  if (!existing) throw new OwnerCrudError(404, 'Time off not found');
  await prisma.timeOff.delete({ where: { id: timeOffId } });
  return { id: timeOffId, deleted: true };
}
