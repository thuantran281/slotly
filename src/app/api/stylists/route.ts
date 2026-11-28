import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { OwnerCrudError } from "@/server/services";
import { createStylist, listStylists } from "@/server/stylists";

export async function GET() {
  try {
    return NextResponse.json({ stylists: await listStylists() });
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("GET /api/stylists failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  try {
    return NextResponse.json({ stylist: await createStylist(body) }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("POST /api/stylists failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}