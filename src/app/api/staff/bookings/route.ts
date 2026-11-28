import { NextResponse } from "next/server";
import { AuthError, requireSession } from "@/lib/auth";
import { listStaffBookings, StaffBookingError } from "@/server/staff-bookings";

function parseDate(value: string | null) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") as any;
    const bookings = await listStaffBookings(session, {
      from: parseDate(searchParams.get("from")),
      to: parseDate(searchParams.get("to")),
      stylistId: searchParams.get("stylistId") || undefined,
      status: ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED", "NO_SHOW"].includes(status) ? status : undefined,
    });
    return NextResponse.json({ bookings });
  } catch (error) {
    if (error instanceof AuthError || error instanceof StaffBookingError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error("GET /api/staff/bookings failed", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}