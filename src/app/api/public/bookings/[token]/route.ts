import { getBookingByToken, ManageBookingError } from "@/server/manage-booking";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  try {
    const result = await getBookingByToken(token);
    return Response.json(result);
  } catch (error) {
    if (error instanceof ManageBookingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("GET /api/public/bookings/[token] failed", error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
