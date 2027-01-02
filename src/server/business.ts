import { withTenant } from '@/lib/db';
import { businessZone } from '@/lib/timezone';

/**
 * Tenant branding and timezone for staff-facing screens, resolved from the
 * session's business id. Falls back to generic defaults for unknown businesses.
 */
export async function getBusinessProfile(businessId: string): Promise<{
  name: string;
  timezone: string;
}> {
  const business = await withTenant(businessId, (tx) =>
    tx.business.findUnique({
      where: { id: businessId },
      select: { name: true, timezone: true },
    }),
  );
  return {
    name: business?.name?.trim() || 'Slotly',
    timezone: businessZone(business?.timezone),
  };
}

/**
 * The zone staff-facing screens should display times in, regardless of the
 * viewer's device zone. Falls back to the app default for unknown businesses.
 */
export async function getBusinessTimezone(businessId: string): Promise<string> {
  return (await getBusinessProfile(businessId)).timezone;
}
