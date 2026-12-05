import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';

const importPromise = import('../src/import-export/table.ts').catch(() => ({} as typeof import('../src/import-export/table.ts')));
const exportPromise = import('../src/import-export/export.ts').catch(() => ({} as typeof import('../src/import-export/export.ts')));

describe('table import', () => {
  it('exposes CSV and TSV availability import', async () => {
    const importer = await importPromise;
    expect(importer.parseAvailabilityTable).toBeTypeOf('function');
  });

  it('maps Traditional Chinese CSV headers and keeps source rows', async () => {
    const importer = await importPromise;
    if (typeof importer.parseAvailabilityTable !== 'function') throw new Error('parseAvailabilityTable is not implemented');
    const result = importer.parseAvailabilityTable('姓名,日期,開始,結束,狀態\n小林,2026-12-06,14:00,17:00,有空');
    expect(result.rows).toEqual([expect.objectContaining({ participantName: '小林', date: '2026-12-06', start: '14:00', end: '17:00', status: 'available' })]);
    expect(result.issues).toHaveLength(0);
  });

  it('accepts tab-separated English headers and reports malformed rows', async () => {
    const importer = await importPromise;
    if (typeof importer.parseAvailabilityTable !== 'function') throw new Error('parseAvailabilityTable is not implemented');
    const result = importer.parseAvailabilityTable('participant\tdate\tstart\tend\tstatus\nA\t2026-12-06\t14:00\t15:00\tavailable\nB\t2026-02-30\t14:00\t15:00\tavailable');
    expect(result.rows).toHaveLength(1);
    expect(result.issues.some((issue: { code: string }) => issue.code === 'invalid-row')).toBe(true);
  });
});

describe('result exports', () => {
  it('exposes plain text, CSV, and calendar exports', async () => {
    const exporter = await exportPromise;
    expect(exporter.buildPlainText).toBeTypeOf('function');
    expect(exporter.buildCsv).toBeTypeOf('function');
    expect(exporter.buildIcs).toBeTypeOf('function');
  });

  it('makes a shareable result without participant names by default', async () => {
    const exporter = await exportPromise;
    if (typeof exporter.buildPlainText !== 'function') throw new Error('buildPlainText is not implemented');
    const report = exporter.buildPlainText({
      title: '週末聚餐', startDate: '2026-12-05', endDate: '2026-12-12', durationMinutes: 120,
      timeZone: 'Asia/Taipei', participants: [{ id: 'p1', name: '小林' }], includeNames: false,
      slots: [{ start: 1, end: 2, attendingIds: ['p1'], possibleIds: [], unavailableIds: [], unknownIds: [], requiredPresent: true, attendanceRatio: 1, preferenceScore: 0 }]
    });
    expect(report).toContain('週末聚餐');
    expect(report).toContain('1/1');
    expect(report).not.toContain('小林');
  });

  it('escapes CSV fields and includes exact ISO times', async () => {
    const exporter = await exportPromise;
    if (typeof exporter.buildCsv !== 'function') throw new Error('buildCsv is not implemented');
    const start = DateTime.fromISO('2026-12-06T14:10', { zone: 'Asia/Taipei' }).toMillis();
    const end = DateTime.fromISO('2026-12-06T16:10', { zone: 'Asia/Taipei' }).toMillis();
    const csv = exporter.buildCsv([{ start, end, attendingIds: ['p1'], possibleIds: [], unavailableIds: [], unknownIds: [], requiredPresent: true, attendanceRatio: 1, preferenceScore: 0 }], [{ id: 'p1', name: '小林,阿林' }], 'Asia/Taipei');
    expect(csv).toContain('2026-12-06T14:10');
    expect(csv).toContain('"小林,阿林"');
  });

  it('builds a valid calendar file and escapes summary text', async () => {
    const exporter = await exportPromise;
    if (typeof exporter.buildIcs !== 'function') throw new Error('buildIcs is not implemented');
    const start = DateTime.fromISO('2026-12-06T14:10', { zone: 'Asia/Taipei' }).toMillis();
    const end = DateTime.fromISO('2026-12-06T16:10', { zone: 'Asia/Taipei' }).toMillis();
    const ics = exporter.buildIcs('聚餐, meetup', start, end, 'Asia/Taipei');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:聚餐\\, meetup');
    expect(ics).toContain('DTSTART:20261206T061000Z');
    expect(ics).toContain('END:VCALENDAR');
  });
});
