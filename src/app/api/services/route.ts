import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { createService, listServices, OwnerCrudError } from "@/server/services";

export async function GET() {
  try {
    return NextResponse.json({ services: await listServices() });
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("GET /api/services failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  try {
    const service = await createService(body);
    return NextResponse.json({ service }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("POST /api/services failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}