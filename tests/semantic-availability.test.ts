import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { analyzeAvailability } from '../src/core/parser';

const context = {
  startDate: '2026-12-21',
  endDate: '2026-12-31',
  timeZone: 'Asia/Taipei',
  referenceDate: '2026-12-05',
  dayWindow: { startMinute: 9 * 60, endMinute: 23 * 60 },
  allowCrossMidnight: false,
  confirmedLanguageConventions: ['taiwan-dot-hour']
};

const minutes = (date: string, hour: number, minute = 0) =>
  DateTime.fromISO(date, { zone: context.timeZone }).startOf('day').plus({ hours: hour, minutes: minute }).toMillis();

describe('contextual Chinese availability analysis', () => {
  it('expands the screenshot common-month date list and keeps the written 24-hour range', () => {
    const result = analyzeAvailability('歐歐：12月以下日期21,23,25,26,27,28,29,30 的中午11:00~18:00都行', context);
    const dates = ['21', '23', '25', '26', '27', '28', '29', '30'].map((day) => `2026-12-${day}`);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toHaveLength(dates.length);
    for (const date of dates) {
      expect(result.intervals).toContainEqual(expect.objectContaining({
        start: minutes(date, 11), end: minutes(date, 18), status: 'available', confirmed: true
      }));
    }
    expect(result.facts.every((fact) => fact.certainty === 'explicit')).toBe(true);
  });

  it('keeps known dates while asking for the endpoints of a vague afternoon-to-evening range', () => {
    const result = analyzeAvailability('昱宏：12月以下日期22,23,24,25,27下午到晚上都可以', context);

    expect(result.intervals).toHaveLength(0);
    expect(result.issues.some((issue) => issue.code === 'ambiguous-daypart-range')).toBe(true);
    expect(result.facts).toContainEqual(expect.objectContaining({
      dateScope: ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-27'],
      certainty: 'unresolved', unresolvedFields: expect.arrayContaining(['startTime', 'endTime'])
    }));
  });

  it('expands a bare date list in the selected range even when the line has a speaker name', () => {
    const result = analyzeAvailability('乙：22,23,24,25,27下午到晚上都可以', context);

    expect(result.facts[0]?.dateScope).toEqual(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-27']);
    expect(result.issues.some((issue) => issue.code === 'ambiguous-daypart-range')).toBe(true);
    expect(result.intervals).toHaveLength(0);
  });

  it('understands the Taiwan dot-hour shorthand as one o’clock onward in the selected daytime window', () => {
    const result = analyzeAvailability('12/22 1.後都可以', context);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-22', 13), end: minutes('2026-12-22', 23), status: 'available', confirmed: true
    }));
  });

  it('scopes positive and negative statements to their own dates', () => {
    const result = analyzeAvailability('12/30不行，12/31都可以', context);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-30', 0), end: minutes('2026-12-31', 0), status: 'unavailable', confirmed: true
    }));
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-31', 9), end: minutes('2026-12-31', 23), status: 'available', confirmed: true
    }));
  });

  it.each(['不方便', '不能參加', '不能参加'])('treats “%s” as a clear negative without a polarity conflict', (term) => {
    const result = analyzeAvailability(`12/27 15:00到17:00${term}`, context);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-27', 15), end: minutes('2026-12-27', 17), status: 'unavailable', confirmed: true
    }));
  });

  it.each(['OK', 'available'])('accepts a positive English response attached to the end time: %s', (term) => {
    const result = analyzeAvailability(`12/29 13:00到15:30${term}`, context);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-29', 13), end: minutes('2026-12-29', 15) + 30 * 60_000, status: 'available', confirmed: true
    }));
  });

  it.each(['皆可', '均可', '可', '能'])('accepts the concise availability ending “%s”', (term) => {
    const result = analyzeAvailability(`12/29 13:00到15:30${term}`, context);

    expect(result.issues).toHaveLength(0);
    expect(result.intervals).toContainEqual(expect.objectContaining({ status: 'available', confirmed: true }));
  });

  it('blocks only an uncertain subrange within otherwise confirmed availability', () => {
    const result = analyzeAvailability('12/22 13:00到18:00有空，但15:00到16:00不確定', context);

    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-22', 13), end: minutes('2026-12-22', 18), status: 'available', confirmed: true
    }));
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-22', 15), end: minutes('2026-12-22', 16), status: 'possible', confirmed: false
    }));
    expect(result.facts.some((fact) => fact.certainty === 'unresolved' && fact.start === minutes('2026-12-22', 15) && fact.end === minutes('2026-12-22', 16))).toBe(true);
  });

  it('interprets “目前31不行 1.後都可以” as a date exception plus one o’clock onward', () => {
    const result = analyzeAvailability('目前31不行 1.後都可以', context);

    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-31', 0), end: minutes('2027-01-01', 0), status: 'unavailable', confirmed: true
    }));
    expect(result.intervals).toContainEqual(expect.objectContaining({
      start: minutes('2026-12-30', 13), end: minutes('2026-12-30', 23), status: 'available', confirmed: true
    }));
    expect(result.issues).toHaveLength(0);
  });
});
