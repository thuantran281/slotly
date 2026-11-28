import { z } from "zod";

const isoDate = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "Invalid ISO date")
  .transform((value) => new Date(value));

export const availabilityQuerySchema = z.object({
  stylistId: z.string().min(1),
  serviceId: z.string().min(1),
  from: isoDate,
  to: isoDate,
  tz: z.string().min(1).optional(),
});

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const createBookingSchema = z.object({
  stylistId: z.string().min(1),
  serviceId: z.string().min(1),
  startsAt: isoDate,
  customer: z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().toLowerCase().email().max(320),
    phone: z
      .string()
      .trim()
      .max(40)
      .optional()
      .transform((value) => (value === "" ? undefined : value)),
  }),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((value) => (value === "" ? undefined : value)),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
