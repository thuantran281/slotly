import { NextResponse } from 'next/server';
import { createTimeOff } from '@/server/stylists';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400, headers: noStoreHeaders({ private: true }) },
    );
  }
  try {
    return NextResponse.json(
      { timeOff: await createTimeOff(id, body) },
      { status: 201, headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:time-off:create',
      method: 'POST',
      path: '/api/stylists/[id]/time-off',
    });
  }
}
