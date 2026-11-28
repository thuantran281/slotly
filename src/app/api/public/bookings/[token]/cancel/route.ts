import { cancelBookingByToken, ManageBookingError } from "@/server/manage-booking";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const result = await cancelBookingByToken(token);
    return Response.json(result);
  } catch (error) {
    if (error instanceof ManageBookingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("POST /api/public/bookings/[token]/cancel failed", error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
