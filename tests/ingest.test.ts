import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { ingestTranscript } from '../src/core/ingest';
import type { EventRecord } from '../src/core/models';

function event(): EventRecord {
  return {
    id: 'event', title: '活動', startDate: '2026-12-06', endDate: '2026-12-06', timeZone: 'Asia/Taipei',
    durationMinutes: 60, stepMinutes: 15, dayWindow: { startMinute: 540, endMinute: 1380 },
    allowCrossMidnight: false, requiredParticipantIds: [], participants: [], messages: [], createdAt: 0, updatedAt: 0
  };
}

describe('chat reply ingestion', () => {
  it('keeps separate messages from the same person instead of replacing earlier intervals', () => {
    const result = ingestTranscript(event(), '小林：2026/12/06 下午2點到4點有空\n小林：2026/12/06 下午5點到6點有空', '2026-12-06');
    expect(result.participants).toHaveLength(1);
    expect(result.participants[0]!.availability.map((interval) => [interval.start, interval.end])).toHaveLength(2);
  });

  it('replaces only the prior reply targeted by a clear later correction', () => {
    const result = ingestTranscript(event(), '小林：2026/12/06 下午2點到4點有空\n小林：更正，我下午3點到4點才有空', '2026-12-06');
    expect(result.issues.some((issue) => issue.code === 'correction-review')).toBe(false);
    expect(result.participants[0]!.availability).toHaveLength(1);
    expect(result.participants[0]!.availability[0]).toMatchObject({ status: 'available', confirmed: true });
    expect(result.participants[0]!.availability[0]!.start).toBeGreaterThan(DateTime.fromISO('2026-12-06T14:00', { zone: 'Asia/Taipei' }).toMillis());
  });

  it('isolates contradictory overlap for human review and preserves nonconflicting boundaries', () => {
    const result = ingestTranscript(event(), '小林：2026/12/06 下午2點到4點有空\n小林：2026/12/06 下午3點到5點沒空', '2026-12-06');
    const intervals = result.participants[0]!.availability;
    const uncertain = intervals.filter((interval) => interval.status === 'possible' && !interval.confirmed);
    const definite = intervals.filter((interval) => interval.status === 'available' && interval.confirmed);
    expect(uncertain).toHaveLength(1);
    expect(definite.map((interval) => [interval.start, interval.end])).toEqual([[intervals[0]!.start, intervals[0]!.start + 60 * 60_000]]);
    expect(intervals.some((interval) => interval.status === 'unavailable' && interval.confirmed)).toBe(true);
  });
});
