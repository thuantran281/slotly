import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/auth';
import { ServicesClient } from './services-client';

export default async function ServicesPage() {
  try {
    await requireOwner();
  } catch {
    redirect('/dashboard');
  }
  return <ServicesClient />;
}
