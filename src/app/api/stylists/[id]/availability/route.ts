import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { OwnerCrudError } from "@/server/services";
import { replaceAvailability } from "@/server/stylists";

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  try {
    return NextResponse.json(await replaceAvailability(id, body));
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("PUT /api/stylists/[id]/availability failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}