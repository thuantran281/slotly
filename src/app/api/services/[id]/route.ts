import { NextResponse } from 'next/server';
import { updateService } from '@/server/services';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function PATCH(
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
    const service = await updateService(id, body);
    return NextResponse.json(
      { service },
      { headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'services:update',
      method: 'PATCH',
      path: '/api/services/[id]',
    });
  }
}
