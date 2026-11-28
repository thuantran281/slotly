import { createBookingSchema } from "@/lib/schemas";
import { BookingError, createPublicBooking } from "@/server/bookings";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createBookingSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const result = await createPublicBooking(slug, parsed.data);
    return Response.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof BookingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }

    console.error("POST /api/public/[slug]/bookings failed", error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
