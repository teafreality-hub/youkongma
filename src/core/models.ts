import { z } from 'zod';
import { AvailabilityIntervalSchema, SemanticFactSchema } from './schemas';

const ParticipantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string()).optional(),
  required: z.boolean(),
  maxDurationMinutes: z.number().int().positive().optional(),
  availability: z.array(AvailabilityIntervalSchema)
});

const SourceMessageSchema = z.object({
  id: z.string().min(1),
  participantId: z.string().optional(),
  rawText: z.string(),
  source: z.string().optional(),
  sentAt: z.number().finite().optional(),
  referenceDate: z.string().optional(),
  issues: z.array(z.object({ code: z.string(), message: z.string(), source: z.string(), severity: z.enum(['review', 'error']) })).optional(),
  facts: z.array(SemanticFactSchema).optional()
});

const TimeZoneSchema = z.string().min(1).refine((value) => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
}, { message: 'timeZone must be a valid IANA time zone' });

export const EventSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  startDate: z.string().date(),
  endDate: z.string().date(),
  timeZone: TimeZoneSchema,
  durationMinutes: z.number().int().min(5).max(1440),
  stepMinutes: z.number().int().min(5).max(1440),
  dayWindow: z.object({ startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(2880) }),
  allowCrossMidnight: z.boolean(),
  requiredParticipantIds: z.array(z.string()),
  participants: z.array(ParticipantSchema),
  messages: z.array(SourceMessageSchema),
  analysisInput: z.string().optional(),
  analysisInputMode: z.literal('members').optional(),
  memberInputs: z.array(z.object({ id: z.string().min(1), name: z.string(), text: z.string() })).optional(),
  analysisReferenceDate: z.string().date().optional(),
  analysisContextKey: z.string().optional(),
  createdAt: z.number().finite(),
  updatedAt: z.number().finite()
}).refine((event) => event.endDate >= event.startDate, { message: 'endDate must be on or after startDate' })
  .refine((event) => event.dayWindow.endMinute > event.dayWindow.startMinute, { message: 'dayWindow must have positive duration' });

export type EventRecord = z.infer<typeof EventSchema>;
export type ParticipantRecord = EventRecord['participants'][number];
export type SourceMessageRecord = EventRecord['messages'][number];
