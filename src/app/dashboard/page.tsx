import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { getBusinessTimezone } from '@/server/business';
import { DashboardClient } from './dashboard-client';

export default async function DashboardPage() {
  try {
    const session = await requireSession();
    const timeZone = await getBusinessTimezone(session.businessId);
    return <DashboardClient session={session} timeZone={timeZone} />;
  } catch {
    redirect('/login');
  }
}
