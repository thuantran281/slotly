-- Add the IN_PROGRESS booking status: the appointment has started but not ended.
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'IN_PROGRESS';
