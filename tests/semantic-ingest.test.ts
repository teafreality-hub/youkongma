import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { ingestTranscript } from '../src/core/ingest';
import { findMatchingWindows } from '../src/core/common-availability';
import type { EventRecord } from '../src/core/models';

const event = (): EventRecord => ({
  id: 'semantic-event', title: '聚會', startDate: '2026-12-21', endDate: '2026-12-31', timeZone: 'Asia/Taipei',
  durationMinutes: 120, stepMinutes: 15, dayWindow: { startMinute: 540, endMinute: 1380 },
  allowCrossMidnight: false, requiredParticipantIds: [], participants: [], messages: [], createdAt: 0, updatedAt: 0
});

const millis = (date: string, hour: number) => DateTime.fromISO(`${date}T${String(hour).padStart(2, '0')}:00`, { zone: 'Asia/Taipei' }).toMillis();

describe('semantic transcript ingestion', () => {
  it('preserves date scope and one consolidated clarification for a vague range', () => {
    const result = ingestTranscript(event(), '昱宏：12月以下日期22,23,24,25,27下午到晚上都可以');

    expect(result.participants[0]?.availability).toHaveLength(0);
    expect(result.facts[0]).toMatchObject({ dateScope: ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-27'], certainty: 'unresolved' });
    expect(result.unresolvedQuestions).toHaveLength(1);
    expect(result.unresolvedQuestions[0]).toMatchObject({ participantName: '昱宏', unresolvedFields: ['startTime', 'endTime'] });
  });

  it.each([
    '小林：除了31都可以',
    '小林：31不行，其餘日期都行'
  ])('marks the excluded date and keeps other selected days available: %s', (text) => {
    const result = ingestTranscript(event(), text);
    const availability = result.participants[0]!.availability;
    expect(availability).toContainEqual(expect.objectContaining({ start: millis('2026-12-30', 9), end: millis('2026-12-30', 23), status: 'available', confirmed: true }));
    expect(availability).not.toContainEqual(expect.objectContaining({ start: millis('2026-12-31', 9), status: 'available' }));
    expect(availability.some((interval) => interval.status === 'unavailable' && DateTime.fromMillis(interval.start, { zone: 'Asia/Taipei' }).toISODate() === '2026-12-31')).toBe(true);
  });

  it('uses a clearly stated local correction and does not keep the superseded range', () => {
    const result = ingestTranscript(event(), '小林：12/22 下午2點到5點可以，喔不對，下午3點到4點才行');
    const availability = result.participants[0]!.availability;

    expect(availability).toHaveLength(1);
    expect(availability[0]).toMatchObject({ start: millis('2026-12-22', 15), end: millis('2026-12-22', 16), status: 'available', confirmed: true });
    expect(result.unresolvedQuestions).toHaveLength(0);
  });

  it('keeps another-person references unresolved without copying their time', () => {
    const result = ingestTranscript(event(), '阿明：12/22 下午2點到4點有空\n小林：我跟阿明一樣');
    const lin = result.participants.find((person) => person.name === '小林');
    expect(lin?.availability).toHaveLength(0);
    expect(result.unresolvedQuestions.some((question) => question.participantName === '小林' && question.code === 'unresolved-reference')).toBe(true);
  });

  it('carves an uncertain subrange out of positive availability while preserving both boundaries', () => {
    const result = ingestTranscript(event(), '小林：12/22 13:00到18:00有空，但15:00到16:00不確定');
    const intervals = result.participants[0]!.availability;

    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 13), end: millis('2026-12-22', 15), status: 'available', confirmed: true }));
    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 15), end: millis('2026-12-22', 16), status: 'possible', confirmed: false }));
    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 16), end: millis('2026-12-22', 18), status: 'available', confirmed: true }));
  });

  it('carves a busy subrange out of positive availability', () => {
    const result = ingestTranscript(event(), '小林：12/22 13:00到18:00都行，不過15:00到16:00有事');
    const intervals = result.participants[0]!.availability;

    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 13), end: millis('2026-12-22', 15), status: 'available' }));
    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 15), end: millis('2026-12-22', 16), status: 'unavailable', confirmed: true }));
    expect(intervals).toContainEqual(expect.objectContaining({ start: millis('2026-12-22', 16), end: millis('2026-12-22', 18), status: 'available' }));
  });

  it('applies a participant’s Chinese two-hour stay limit to the parsed availability interval', () => {
    const result = ingestTranscript(event(), '小林：12/22 下午1點到6點有空，我最多只能待兩小時');
    const participant = result.participants[0]!;
    const base = { window: { start: millis('2026-12-22', 13), end: millis('2026-12-22', 18) }, requiredParticipantIds: [participant.id] };

    expect(participant.availability[0]?.maxDurationMinutes).toBe(120);
    expect(findMatchingWindows([participant], { ...base, durationMs: 120 * 60_000 })).toHaveLength(1);
    expect(findMatchingWindows([participant], { ...base, durationMs: 180 * 60_000 })).toHaveLength(0);
  });
});
