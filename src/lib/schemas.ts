import { z } from 'zod';
import { MAX_AVAILABILITY_RANGE_MS } from '@/lib/availability-window';

const isoDate = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid ISO date')
  .transform((value) => new Date(value));

export const availabilityQuerySchema = z
  .object({
    stylistId: z.string().min(1),
    serviceId: z.string().min(1),
    from: isoDate,
    to: isoDate,
    tz: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    const span = value.to.getTime() - value.from.getTime();
    if (span <= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'to must be after from',
      });
      return;
    }
    if (span > MAX_AVAILABILITY_RANGE_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: 'Date range is too large',
      });
    }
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
      .transform((value) => (value === '' ? undefined : value)),
  }),
  notes: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
});

export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const rescheduleBookingSchema = z.object({
  startsAt: isoDate,
});

const timeHHMM = z
  .string()
  .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Use HH:MM 24h format');

export const serviceInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  durationMin: z.number().int().positive().max(480),
  bufferAfterMin: z.number().int().min(0).max(120).default(10),
  priceCents: z.number().int().min(0),
  isActive: z.boolean().optional().default(true),
});

export const servicePatchSchema = serviceInputSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field required',
  });

export const stylistInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  color: z
    .string()
    .trim()
    .regex(/^#([0-9a-fA-F]{6})$/, 'Use #RRGGBB'),
  isActive: z.boolean().optional().default(true),
});

export const stylistPatchSchema = stylistInputSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: 'At least one field required',
  });

export const stylistServicesSchema = z.object({
  serviceIds: z.array(z.string().min(1)),
});

export const availabilityRuleSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    startTime: timeHHMM,
    endTime: timeHHMM,
  })
  .refine((v) => v.startTime < v.endTime, {
    message: 'startTime must be before endTime',
    path: ['endTime'],
  });

export const availabilityPutSchema = z.object({
  rules: z.array(availabilityRuleSchema),
});

export const timeOffInputSchema = z
  .object({
    startsAt: isoDate,
    endsAt: isoDate,
    reason: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => (v === '' ? undefined : v)),
  })
  .refine((v) => v.startsAt < v.endsAt, {
    message: 'startsAt must be before endsAt',
    path: ['endsAt'],
  });
