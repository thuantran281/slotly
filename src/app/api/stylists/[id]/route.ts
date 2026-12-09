import { NextResponse } from 'next/server';
import { updateStylist } from '@/server/stylists';
import { apiErrorResponse } from '@/server/api-error';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  try {
    return NextResponse.json({ stylist: await updateStylist(id, body) });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:update',
      method: 'PATCH',
      path: '/api/stylists/[id]',
    });
  }
}
