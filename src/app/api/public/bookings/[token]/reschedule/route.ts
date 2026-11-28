import { z } from "zod";
import { ManageBookingError, rescheduleBookingByToken } from "@/server/manage-booking";

const rescheduleSchema = z.object({
  startsAt: z
    .string()
    .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid ISO date")
    .transform((value) => new Date(value)),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid request", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  try {
    const result = await rescheduleBookingByToken(token, parsed.data.startsAt);
    return Response.json(result);
  } catch (error) {
    if (error instanceof ManageBookingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("POST /api/public/bookings/[token]/reschedule failed", error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
