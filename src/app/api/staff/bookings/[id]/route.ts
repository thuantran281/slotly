import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireSession } from "@/lib/auth";
import { StaffBookingError, updateStaffBookingStatus } from "@/server/staff-bookings";

const schema = z.object({ status: z.enum(["COMPLETED", "NO_SHOW"]) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    const { id } = await params;

    let body: unknown;
    try { body = await request.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

    const booking = await updateStaffBookingStatus(session, id, parsed.data.status);
    return NextResponse.json({ booking });
  } catch (error) {
    if (error instanceof AuthError || error instanceof StaffBookingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("PATCH /api/staff/bookings/[id] failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}