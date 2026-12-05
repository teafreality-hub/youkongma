import { describe, expect, it } from 'vitest';

const backupPromise = import('../src/storage/backup.ts').catch(() => ({} as typeof import('../src/storage/backup.ts')));

const event = {
  id: 'event-1',
  title: '週末聚餐',
  startDate: '2026-12-05',
  endDate: '2026-12-12',
  timeZone: 'Asia/Taipei',
  durationMinutes: 120,
  stepMinutes: 15,
  dayWindow: { startMinute: 540, endMinute: 1380 },
  allowCrossMidnight: false,
  requiredParticipantIds: ['p1'],
  participants: [{ id: 'p1', name: '小林', required: true, availability: [] }],
  messages: [{ id: 'm1', participantId: 'p1', rawText: '12/6 下午2點到5點有空', referenceDate: '2026-12-05' }],
  createdAt: 1796465944000,
  updatedAt: 1796465944000
};

describe('versioned local backup', () => {
  it('exposes backup creation and validation', async () => {
    const backup = await backupPromise;
    expect(backup.createBackup).toBeTypeOf('function');
    expect(backup.parseBackup).toBeTypeOf('function');
  });

  it('round-trips all source and reviewed event data', async () => {
    const backup = await backupPromise;
    if (typeof backup.createBackup !== 'function' || typeof backup.parseBackup !== 'function') throw new Error('backup functions are not implemented');
    const serialized = backup.createBackup([event], '2026-12-05T00:00:00.000Z');
    expect(JSON.parse(serialized)).toMatchObject({ format: 'youkongma-backup', schemaVersion: 1, events: [event] });
    expect(backup.parseBackup(serialized).events).toEqual([event]);
  });

  it('loads V1.0.1 JSON records without V2 analysis metadata', async () => {
    const backup = await backupPromise;
    if (typeof backup.parseBackup !== 'function') throw new Error('parseBackup is not implemented');
    const legacy = backup.parseBackup(JSON.stringify({
      format: 'youkongma-backup', schemaVersion: 1, exportedAt: '2026-12-05T00:00:00.000Z', events: [event]
    }));
    expect(legacy.events[0]).toMatchObject({ id: 'event-1', messages: [{ rawText: '12/6 下午2點到5點有空' }] });
    expect(legacy.events[0]?.analysisInput).toBeUndefined();
    expect(legacy.events[0]?.analysisContextKey).toBeUndefined();
  });

  it('round-trips confirmed interpretations and their local analysis context', async () => {
    const backup = await backupPromise;
    if (typeof backup.createBackup !== 'function' || typeof backup.parseBackup !== 'function') throw new Error('backup functions are not implemented');
    const confirmed = {
      ...event,
      analysisInput: '小林：12/6 下午到晚上都可以',
      analysisReferenceDate: '2026-12-05',
      analysisContextKey: '["2026-12-05","2026-12-12","Asia/Taipei"]',
      messages: [{
        ...event.messages[0]!,
        issues: [],
        facts: [{
          participantId: 'p1', participantName: '小林', sourceMessageId: 'm1', source: '下午到晚上',
          sourceSpan: { start: 0, end: 7 }, dateScope: ['2026-12-06'], status: 'available' as const,
          start: 1796533200000, end: 1796569200000, certainty: 'confirmed' as const, unresolvedFields: []
        }]
      }]
    };
    const serialized = backup.createBackup([confirmed], '2026-12-05T00:00:00.000Z');
    expect(backup.parseBackup(serialized).events[0]).toEqual(confirmed);
  });

  it('rejects malformed data and unknown schema versions without partial restore', async () => {
    const backup = await backupPromise;
    if (typeof backup.parseBackup !== 'function') throw new Error('parseBackup is not implemented');
    expect(() => backup.parseBackup('{broken')).toThrow();
    expect(() => backup.parseBackup(JSON.stringify({ format: 'youkongma-backup', schemaVersion: 99, events: [event] }))).toThrow();
    expect(() => backup.parseBackup(JSON.stringify({ format: 'youkongma-backup', schemaVersion: 1, events: [{ ...event, endDate: '2026-11-01' }] }))).toThrow();
  });
});
