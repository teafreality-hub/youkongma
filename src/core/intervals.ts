import type { TimeInterval } from './types';

export function mergeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  const sorted = intervals
    .filter((interval) => Number.isFinite(interval.start) && Number.isFinite(interval.end) && interval.end > interval.start)
    .map(({ start, end }) => ({ start, end }))
    .sort((left, right) => left.start - right.start || left.end - right.end);

  const merged: TimeInterval[] = [];
  for (const interval of sorted) {
    const last = merged.at(-1);
    if (!last || interval.start > last.end) {
      merged.push(interval);
    } else {
      last.end = Math.max(last.end, interval.end);
    }
  }
  return merged;
}

export function intersectIntervals(left: TimeInterval[], right: TimeInterval[]): TimeInterval[] {
  const a = mergeIntervals(left);
  const b = mergeIntervals(right);
  const result: TimeInterval[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    const start = Math.max(a[i]!.start, b[j]!.start);
    const end = Math.min(a[i]!.end, b[j]!.end);
    if (end > start) result.push({ start, end });
    if (a[i]!.end <= b[j]!.end) i += 1;
    else j += 1;
  }
  return result;
}

export function subtractIntervals(base: TimeInterval[], exclusions: TimeInterval[]): TimeInterval[] {
  const source = mergeIntervals(base);
  const blocked = mergeIntervals(exclusions);
  const result: TimeInterval[] = [];

  for (const interval of source) {
    let cursor = interval.start;
    for (const exclusion of blocked) {
      if (exclusion.end <= cursor) continue;
      if (exclusion.start >= interval.end) break;
      if (exclusion.start > cursor) result.push({ start: cursor, end: Math.min(exclusion.start, interval.end) });
      cursor = Math.max(cursor, exclusion.end);
      if (cursor >= interval.end) break;
    }
    if (cursor < interval.end) result.push({ start: cursor, end: interval.end });
  }
  return result;
}

export function clipIntervals(intervals: TimeInterval[], window: TimeInterval): TimeInterval[] {
  if (window.end <= window.start) return [];
  return intersectIntervals(intervals, [window]);
}
