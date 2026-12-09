import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/auth';
import { DEFAULT_TIMEZONE } from '@/lib/timezone';
import { getBusinessTimezone } from '@/server/business';
import { AvailabilityClient } from './availability-client';

export default async function AvailabilityPage() {
  let timeZone = DEFAULT_TIMEZONE;
  try {
    const session = await requireOwner();
    timeZone = await getBusinessTimezone(session.businessId);
  } catch {
    redirect('/dashboard');
  }
  return <AvailabilityClient timeZone={timeZone} />;
}
