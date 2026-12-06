import { DateTime } from 'luxon';
import type { TimeInterval } from './types';

type DateRange = { startDate: string; endDate: string; timeZone: string };
type DailyWindow = { startMinute: number; endMinute: number };

export function buildDailySearchWindows(range: DateRange, dailyWindow: DailyWindow): TimeInterval[] {
  const firstDay = DateTime.fromISO(range.startDate, { zone: range.timeZone }).startOf('day');
  const lastDay = DateTime.fromISO(range.endDate, { zone: range.timeZone }).startOf('day');
  const rangeStart = firstDay.toMillis();
  const rangeEnd = lastDay.plus({ days: 1 }).toMillis();
  const dayCount = DateTime.fromISO(range.endDate, { zone: 'UTC' })
    .diff(DateTime.fromISO(range.startDate, { zone: 'UTC' }), 'days').days;
  const windows: TimeInterval[] = [];

  for (let offset = 0; offset <= dayCount; offset += 1) {
    const day = firstDay.plus({ days: offset });
    const dayStart = day.plus({ minutes: dailyWindow.startMinute }).toMillis();
    const endDays = Math.floor(dailyWindow.endMinute / 1440);
    const endMinutes = dailyWindow.endMinute % 1440;
    const dayEnd = day.plus({ days: endDays }).startOf('day').plus({ minutes: endMinutes }).toMillis();
    const start = Math.max(dayStart, rangeStart);
    const end = Math.min(dayEnd, rangeEnd);
    if (end > start) windows.push({ start, end });
  }

  return windows;
}
