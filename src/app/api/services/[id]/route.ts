import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { OwnerCrudError, updateService } from "@/server/services";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  try {
    const service = await updateService(id, body);
    return NextResponse.json({ service });
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("PATCH /api/services/[id] failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}