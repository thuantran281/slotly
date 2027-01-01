import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { getBusinessProfile } from '@/server/business';
import { DashboardClient } from './dashboard-client';

export default async function DashboardPage() {
  try {
    const session = await requireSession();
    const profile = await getBusinessProfile(session.businessId);
    return (
      <DashboardClient
        session={session}
        timeZone={profile.timezone}
        businessName={profile.name}
      />
    );
  } catch {
    redirect('/login');
  }
}
