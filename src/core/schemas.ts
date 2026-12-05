import { z } from 'zod';

export const AvailabilityIntervalSchema = z.object({
  start: z.number().finite(),
  end: z.number().finite(),
  status: z.enum(['available', 'unavailable', 'possible']),
  confirmed: z.boolean(),
  source: z.string(),
  preference: z.number().optional()
}).refine((interval) => interval.end > interval.start, { message: 'interval end must be after start' });
