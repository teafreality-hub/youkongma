import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { parserCorpus } from './fixtures/parser-corpus';

const parserPromise = import('../src/core/parser.ts').catch(() => ({} as typeof import('../src/core/parser.ts')));
const options = {
  startDate: '2026-12-05',
  endDate: '2026-12-12',
  timeZone: 'Asia/Taipei',
  referenceDate: '2026-12-05',
  dayWindow: { startMinute: 9 * 60, endMinute: 23 * 60 }
};

describe('Chinese availability parser', () => {
  it('exposes a parseAvailability function', async () => {
    const parser = await parserPromise;
    expect(parser.parseAvailability).toBeTypeOf('function');
  });

  it.each(parserCorpus)('parses supported explicit wording $category', async ({ text, expectedDate, startMinute, endMinute }) => {
    const parser = await parserPromise;
    if (typeof parser.parseAvailability !== 'function') throw new Error('parseAvailability is not implemented');
    const result = parser.parseAvailability(text, options);
    const expectedStart = DateTime.fromISO(expectedDate, { zone: options.timeZone }).startOf('day').plus({ minutes: startMinute }).toMillis();
    const expectedEnd = DateTime.fromISO(expectedDate, { zone: options.timeZone }).startOf('day').plus({ minutes: endMinute }).toMillis();
    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({ start: expectedStart, end: expectedEnd, status: 'available', confirmed: true }));
  });

  it('keeps a vague daypart pending review until the user confirms its range', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('12/6 星期日下午有空', options);
    expect(result.intervals[0]).toMatchObject({ status: 'possible', confirmed: false });
    expect(result.issues.some((issue: { code: string }) => issue.code === 'daypart-review')).toBe(true);
  });

  it('does not guess a morning or evening for an ambiguous clock time', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('12/6 7-9點可以', options);
    expect(result.intervals).toHaveLength(0);
    expect(result.issues.some((issue: { code: string }) => issue.code === 'ambiguous-meridiem')).toBe(true);
  });

  it('does not interpret relative dates without a message reference date', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('明天晚上7點到9點有空', { ...options, referenceDate: undefined });
    expect(result.intervals).toHaveLength(0);
    expect(result.issues.some((issue: { code: string }) => issue.code === 'missing-reference-date')).toBe(true);
  });

  it('flags invalid calendar dates instead of rolling them forward', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('2/30 下午2點到3點有空', options);
    expect(result.intervals).toHaveLength(0);
    expect(result.issues.some((issue: { code: string }) => issue.code === 'invalid-date')).toBe(true);
  });

  it('treats a busy exception as unavailable while leaving the rest of the day unknown', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('12/6 下午3點到4點不行', options);
    expect(result.intervals).toContainEqual(expect.objectContaining({ status: 'unavailable', confirmed: true }));
    expect(result.intervals).toHaveLength(1);
  });

  it('uses a clear local correction and leaves an unresolved person reference pending', async () => {
    const parser = await parserPromise;
    const correction = parser.parseAvailability('12/6 下午2點到5點可以，喔不對，下午3點到4點才行', options);
    const reference = parser.parseAvailability('12/6 我跟阿明一樣', options);
    expect(correction.issues.some((issue: { code: string }) => issue.code === 'correction-review')).toBe(false);
    expect(correction.intervals).toHaveLength(1);
    expect(correction.intervals[0]).toMatchObject({ start: DateTime.fromISO('2026-12-06T15:00', { zone: options.timeZone }).toMillis(), end: DateTime.fromISO('2026-12-06T16:00', { zone: options.timeZone }).toMillis(), status: 'available', confirmed: true });
    expect(reference.intervals).toHaveLength(0);
    expect(reference.issues.some((issue: { code: string }) => issue.code === 'unresolved-reference')).toBe(true);
  });

  it('expands a weekly weekday rule only within the configured date range', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('每週三晚上7點到9點有空', { ...options, endDate: '2026-12-19' });
    expect(result.intervals.map((interval) => DateTime.fromMillis(interval.start, { zone: options.timeZone }).toISODate())).toEqual(['2026-12-09', '2026-12-16']);
  });

  it('uses the configured daily window for an explicit only-weekday rule', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('只有週六可以', options);
    const saturdayFreeDates = result.intervals
      .filter((interval) => interval.status === 'available')
      .map((interval) => DateTime.fromMillis(interval.start, { zone: options.timeZone }).toISODate());
    expect(saturdayFreeDates).toEqual(['2026-12-05', '2026-12-12']);
    expect(result.intervals.some((interval) => interval.status === 'unavailable')).toBe(true);
  });

  it('subtracts an explicitly excepted weekday from the configured schedule window', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('除了週六之外，其他日子都可以', options);
    expect(result.intervals).toHaveLength(6);
    expect(result.intervals.every((interval) => interval.status === 'available' && interval.confirmed)).toBe(true);
    expect(result.intervals.every((interval) => {
      const day = DateTime.fromMillis(interval.start, { zone: options.timeZone });
      return day.weekday !== 6 && day.hour === 9 && day.minute === 0;
    })).toBe(true);
  });

  it('supports the explicitly labeled Republic of China year', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('114年12月20日 下午2點到5點有空', {
      ...options, startDate: '2025-01-01', endDate: '2026-12-31'
    });
    expect(result.issues).toHaveLength(0);
    expect(DateTime.fromMillis(result.intervals[0]!.start, { zone: options.timeZone }).toISODate()).toBe('2025-12-20');
  });

  it('requires confirmation when the named weekday conflicts with its date', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('12/6 星期一下午2點到5點有空', options);
    expect(result.issues.some((issue: { code: string }) => issue.code === 'weekday-mismatch')).toBe(true);
    expect(result.intervals.every((interval) => !interval.confirmed)).toBe(true);
  });

  it('handles an explicitly stated cross-midnight range only when enabled', async () => {
    const parser = await parserPromise;
    const text = '12/6 晚上10點到凌晨2點有空';
    const result = parser.parseAvailability(text, { ...options, allowCrossMidnight: true });
    const start = DateTime.fromISO('2026-12-06T22:00', { zone: options.timeZone }).toMillis();
    const end = DateTime.fromISO('2026-12-07T02:00', { zone: options.timeZone }).toMillis();
    expect(result.intervals).toContainEqual(expect.objectContaining({ start, end, status: 'available', confirmed: true }));
    expect(parser.parseAvailability(text, { ...options, allowCrossMidnight: false }).issues.some((issue: { code: string }) => issue.code === 'cross-midnight-review')).toBe(true);
  });

  it('accepts 24:00 as a day-end boundary and rejects 25:00', async () => {
    const parser = await parserPromise;
    const valid = parser.parseAvailability('12/6 23:00到24:00有空', options);
    const invalid = parser.parseAvailability('12/6 25:00到26:00有空', options);
    expect(valid.intervals[0]?.end).toBe(DateTime.fromISO('2026-12-07T00:00', { zone: options.timeZone }).toMillis());
    expect(invalid.intervals).toHaveLength(0);
    expect(invalid.issues.some((issue: { code: string }) => issue.code === 'invalid-time')).toBe(true);
  });

  it('parses an explicit English date without guessing the date from today', async () => {
    const parser = await parserPromise;
    const result = parser.parseAvailability('Dec 6, 2026 7pm to 9pm available', options);
    expect(result.issues).toHaveLength(0);
    expect(DateTime.fromMillis(result.intervals[0]!.start, { zone: options.timeZone }).toISODate()).toBe('2026-12-06');
    expect(DateTime.fromMillis(result.intervals[0]!.start, { zone: options.timeZone }).hour).toBe(19);
  });

  it('uses the configured search boundary for after and before expressions', async () => {
    const parser = await parserPromise;
    const after = parser.parseAvailability('12/6 晚上7點後有空', options);
    const before = parser.parseAvailability('12/6 上午10點以前有空', options);
    expect(after.intervals[0]?.start).toBe(DateTime.fromISO('2026-12-06T19:00', { zone: options.timeZone }).toMillis());
    expect(after.intervals[0]?.end).toBe(DateTime.fromISO('2026-12-06T23:00', { zone: options.timeZone }).toMillis());
    expect(before.intervals[0]?.start).toBe(DateTime.fromISO('2026-12-06T09:00', { zone: options.timeZone }).toMillis());
    expect(before.intervals[0]?.end).toBe(DateTime.fromISO('2026-12-06T10:00', { zone: options.timeZone }).toMillis());
  });
});
