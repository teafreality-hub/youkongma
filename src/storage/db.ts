import Dexie, { type Table } from 'dexie';
import type { EventRecord } from '../core/models';

class YoukongmaDatabase extends Dexie {
  events!: Table<EventRecord, string>;

  constructor() {
    super('youkongma-local');
    this.version(1).stores({ events: 'id, updatedAt, startDate, endDate' });
  }
}

export const db = new YoukongmaDatabase();

export async function listEvents(): Promise<EventRecord[]> {
  return db.events.orderBy('updatedAt').reverse().toArray();
}

export async function saveEvent(event: EventRecord): Promise<void> {
  await db.events.put(event);
}

export async function deleteEvent(id: string): Promise<void> {
  await db.events.delete(id);
}

export async function clearAllEvents(): Promise<void> {
  await db.events.clear();
}
