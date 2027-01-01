import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { noStoreHeaders } from '@/server/api-response';

export async function GET() {
  const session = await getSession();
  if (!session)
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: noStoreHeaders({ private: true }) },
    );
  return NextResponse.json(
    { user: session },
    { headers: noStoreHeaders({ private: true }) },
  );
}
