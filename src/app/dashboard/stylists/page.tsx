import { redirect } from 'next/navigation';
import { requireOwner } from '@/lib/auth';
import { StylistsClient } from './stylists-client';

export default async function StylistsPage() {
  try {
    await requireOwner();
  } catch {
    redirect('/dashboard');
  }
  return <StylistsClient />;
}
