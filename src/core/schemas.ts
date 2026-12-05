import { z } from 'zod';

export const AvailabilityIntervalSchema = z.object({
  start: z.number().finite(),
  end: z.number().finite(),
  status: z.enum(['available', 'unavailable', 'possible']),
  confirmed: z.boolean(),
  source: z.string(),
  preference: z.number().optional(),
  maxDurationMinutes: z.number().int().positive().optional()
}).refine((interval) => interval.end > interval.start, { message: 'interval end must be after start' });

export const SemanticFactSchema = z.object({
  participantId: z.string().optional(),
  participantName: z.string().optional(),
  sourceMessageId: z.string().optional(),
  source: z.string(),
  sourceSpan: z.object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() }),
  dateScope: z.array(z.string().date()),
  status: z.enum(['available', 'unavailable', 'possible']),
  start: z.number().finite().optional(),
  end: z.number().finite().optional(),
  maxDurationMinutes: z.number().int().positive().optional(),
  certainty: z.enum(['explicit', 'contextual', 'confirmed', 'unresolved']),
  unresolvedFields: z.array(z.string())
}).refine((fact) => fact.start === undefined || fact.end === undefined || fact.end > fact.start, {
  message: 'fact end must be after start'
});
