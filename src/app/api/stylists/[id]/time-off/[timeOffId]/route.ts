import { NextResponse } from 'next/server';
import { deleteTimeOff } from '@/server/stylists';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; timeOffId: string }> },
) {
  const { id, timeOffId } = await params;
  try {
    return NextResponse.json(await deleteTimeOff(id, timeOffId), {
      headers: noStoreHeaders({ private: true }),
    });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:time-off:delete',
      method: 'DELETE',
      path: '/api/stylists/[id]/time-off/[timeOffId]',
    });
  }
}
