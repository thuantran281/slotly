import { prisma } from '@/lib/db';
import { businessZone } from '@/lib/timezone';

/**
 * The zone staff-facing screens should display times in, regardless of the
 * viewer's device zone. Falls back to the app default for unknown businesses.
 */
export async function getBusinessTimezone(businessId: string): Promise<string> {
  const business = await prisma.business.findUnique({
    where: { id: businessId },
    select: { timezone: true },
  });
  return businessZone(business?.timezone);
}
