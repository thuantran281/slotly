import { NextResponse } from 'next/server';
import { createService, listServices } from '@/server/services';
import { apiErrorResponse } from '@/server/api-error';
import { noStoreHeaders } from '@/server/api-response';

export async function GET() {
  try {
    return NextResponse.json(
      { services: await listServices() },
      { headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'services:list',
      method: 'GET',
      path: '/api/services',
    });
  }
}

export async function POST(request: Request) {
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
    const service = await createService(body);
    return NextResponse.json(
      { service },
      { status: 201, headers: noStoreHeaders({ private: true }) },
    );
  } catch (error) {
    return apiErrorResponse(error, {
      source: 'services:create',
      method: 'POST',
      path: '/api/services',
    });
  }
}
