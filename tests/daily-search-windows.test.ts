import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { buildDailySearchWindows } from '../src/core/daily-search-windows';

const zone = 'Asia/Taipei';
const at = (value: string) => DateTime.fromISO(value, { zone }).toMillis();
const dailyWindow = { startMinute: 22 * 60, endMinute: 26 * 60 };

describe('daily search windows', () => {
  it('clips a cross-midnight window at the end of the selected date range', () => {
    expect(buildDailySearchWindows({ startDate: '2026-12-21', endDate: '2026-12-21', timeZone: zone }, dailyWindow)).toEqual([
      { start: at('2026-12-21T22:00'), end: at('2026-12-22T00:00') }
    ]);
  });

  it('includes the next-day portion when the selected range includes that date', () => {
    expect(buildDailySearchWindows({ startDate: '2026-12-21', endDate: '2026-12-22', timeZone: zone }, dailyWindow)[0]).toEqual({
      start: at('2026-12-21T22:00'), end: at('2026-12-22T02:00')
    });
  });
});
