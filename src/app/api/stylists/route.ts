import { NextResponse } from 'next/server';
import { createStylist, listStylists } from '@/server/stylists';
import { apiErrorResponse } from '@/server/api-error';

export async function GET() {
  try {
    return NextResponse.json({ stylists: await listStylists() });
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:list',
      method: 'GET',
      path: '/api/stylists',
    });
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  try {
    return NextResponse.json(
      { stylist: await createStylist(body) },
      { status: 201 },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'stylists:create',
      method: 'POST',
      path: '/api/stylists',
    });
  }
}
