import { NextResponse } from "next/server";
import { AuthError } from "@/lib/auth";
import { OwnerCrudError } from "@/server/services";
import { deleteTimeOff } from "@/server/stylists";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string; timeOffId: string }> }) {
  const { id, timeOffId } = await params;
  try {
    return NextResponse.json(await deleteTimeOff(id, timeOffId));
  } catch (error) {
    if (error instanceof AuthError || error instanceof OwnerCrudError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("DELETE /api/stylists/[id]/time-off/[timeOffId] failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}