import { NextResponse } from 'next/server';
import { setStylistServices } from '@/server/stylists';
import { apiErrorResponse } from '@/server/api-error';

export async function PUT(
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
    return NextResponse.json(await setStylistServices(id, body));
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:service-assignments',
      method: 'PUT',
      path: '/api/stylists/[id]/services',
    });
  }
}
