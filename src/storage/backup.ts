import { z } from 'zod';
import { EventSchema, type EventRecord } from '../core/models';

const BackupSchema = z.object({
  format: z.literal('youkongma-backup'),
  schemaVersion: z.literal(1),
  exportedAt: z.string().datetime(),
  events: z.array(EventSchema)
});

export function createBackup(events: EventRecord[], exportedAt = new Date().toISOString()): string {
  const envelope = BackupSchema.parse({ format: 'youkongma-backup', schemaVersion: 1, exportedAt, events });
  return JSON.stringify(envelope, null, 2);
}

export function parseBackup(input: string | unknown): z.infer<typeof BackupSchema> {
  const value = typeof input === 'string' ? JSON.parse(input) : input;
  return BackupSchema.parse(value);
}
