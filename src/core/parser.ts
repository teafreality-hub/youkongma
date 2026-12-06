import * as chrono from 'chrono-node';
import { DateTime } from 'luxon';
import type { AvailabilityInterval, ParseContext, ParseIssue, ParseResult, ParserOptions, SemanticFact } from './types';

type DateExtraction = { dates: string[]; issues: ParseIssue[]; weekdayOnly: boolean; onlyWeekday: boolean; exceptWeekday: boolean };
type TimeAtom = { period?: string | undefined; raw: string; minute?: string | undefined; half?: string | undefined; meridiem?: string | undefined; hasColon: boolean; dayBoundary?: boolean };
type TimeRange = { start: TimeAtom; end: TimeAtom };

const weekdayNumber: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7
};
const weekdayPattern = '(?:星期|週|周|禮拜|礼拜)([一二三四五六日天])';
const timeAtomSource = '(?:(凌晨|早上|上午|中午|下午|傍晚|晚上|深夜)\\s*)?(\\d{1,2}|[零〇一二三四五六七八九十兩两]+)(?:[:：](\\d{2}))?\\s*(?:點|点|時|时)?\\s*(半)?\\s*(AM|PM)?';
const numberWords: Record<string, number> = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

function addIssue(issues: ParseIssue[], code: string, message: string, source: string, severity: ParseIssue['severity'] = 'review') {
  issues.push({ code, message, source, severity });
}

function normalize(text: string): string {
  return text
    .replace(/[０-９]/g, (character) => String.fromCharCode(character.charCodeAt(0) - 0xfee0))
    .replace(/[：]/g, ':')
    .replace(/[，、；]/g, ',')
    .replace(/(?<=\d)[.．](?=\s*(?:後|后))/g, '點')
    .replace(/[～〜–—]/g, '~')
    .replace(/\s+/g, ' ')
    .trim();
}

function chineseNumber(value: string): number | undefined {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === '十') return 10;
  if (value.startsWith('十')) return 10 + (numberWords[value[1] ?? ''] ?? 0);
  if (value.endsWith('十')) return (numberWords[value[0] ?? ''] ?? 1) * 10;
  if (value.includes('十')) {
    const [tens, ones] = value.split('十');
    return (numberWords[tens ?? ''] ?? 1) * 10 + (numberWords[ones ?? ''] ?? 0);
  }
  if (value.length === 1) return numberWords[value];
  return undefined;
}

function validDate(year: number, month: number, day: number): DateTime | null {
  const result = DateTime.fromObject({ year, month, day }, { zone: 'UTC' });
  return result.isValid && result.year === year && result.month === month && result.day === day ? result : null;
}

function datesFromMonthDay(month: number, day: number, explicitYear: number | undefined, options: ParserOptions, source: string, issues: ParseIssue[]): string[] {
  const start = DateTime.fromISO(options.startDate, { zone: 'UTC' });
  const end = DateTime.fromISO(options.endDate, { zone: 'UTC' });
  const years = explicitYear ? [explicitYear] : Array.from({ length: end.year - start.year + 1 }, (_, index) => start.year + index);
  const found: string[] = [];
  let invalid = false;
  for (const year of years) {
    const date = validDate(year, month, day);
    if (!date) {
      invalid = true;
      continue;
    }
    if (date >= start && date <= end) found.push(date.toISODate()!);
  }
  if (invalid) addIssue(issues, 'invalid-date', '這個日期不存在，請修正後再採用。', source, 'error');
  if (found.length === 0 && !invalid) addIssue(issues, 'date-outside-range', '日期不在這次統計範圍內。', source);
  if (!explicitYear && found.length > 1) addIssue(issues, 'ambiguous-year', '這個月日對應到多個年份，請選擇正確日期。', source);
  return found.length === 1 || explicitYear ? found : [];
}

function weekdayDates(text: string, options: ParserOptions): string[] {
  const start = DateTime.fromISO(options.startDate, { zone: 'UTC' });
  const end = DateTime.fromISO(options.endDate, { zone: 'UTC' });
  const wanted = new Set<number>();
  for (const match of text.matchAll(new RegExp(weekdayPattern, 'g'))) wanted.add(weekdayNumber[match[1] ?? '']!);
  const weekend = /週末|周末/.test(text);
  const weekdays = /平日|工作日|工作天/.test(text);
  const dates: string[] = [];
  for (let day = start; day <= end; day = day.plus({ days: 1 })) {
    if (wanted.has(day.weekday) || (weekend && (day.weekday === 6 || day.weekday === 7)) || (weekdays && day.weekday <= 5)) dates.push(day.toISODate()!);
  }
  return dates;
}

function extractDates(text: string, options: ParserOptions): DateExtraction {
  const issues: ParseIssue[] = [];
  const dates: string[] = [];
  const add = (values: string[]) => dates.push(...values);
  const dateText = text.replace(/(?:上午|早上|中午|下午|傍晚|晚上|凌晨|深夜)/g, ' ');

  const yearFirst = /(?<!\d)(20\d{2})\s*[/-]\s*(\d{1,2})\s*[/-]\s*(\d{1,2})(?!\d)|(?<!\d)(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?/g;
  for (const match of dateText.matchAll(yearFirst)) {
    const year = Number(match[1] ?? match[4]);
    const month = Number(match[2] ?? match[5]);
    const day = Number(match[3] ?? match[6]);
    add(datesFromMonthDay(month, day, year, options, match[0], issues));
  }

  const rocYear = /(?<!\d)(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*(?:日|號|号)?/g;
  for (const match of dateText.matchAll(rocYear)) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 1 || year > 999) {
      addIssue(issues, 'invalid-date', '民國年份格式無效。', match[0], 'error');
      continue;
    }
    add(datesFromMonthDay(month, day, year + 1911, options, match[0], issues));
  }

  const chineseMonth = /(?<!\d)(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*(?:日|號|号)?/g;
  for (const match of dateText.matchAll(chineseMonth)) {
    if (/\d{2,3}\s*年\s*$/.test(dateText.slice(0, match.index))) continue;
    const year = match[1] ? Number(match[1]) : undefined;
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) add(datesFromMonthDay(month, day, year, options, match[0], issues));
  }

  const monthDay = /(?<![\d:/])(?:(\d{1,2})\s*[/-]\s*(\d{1,2}))(?!\s*(?:[:.]|點|点|時|时))/g;
  for (const match of dateText.matchAll(monthDay)) {
    const month = Number(match[1]);
    const day = Number(match[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) add(datesFromMonthDay(month, day, undefined, options, match[0], issues));
  }

  const relativeMap: Record<string, number> = { 今天: 0, 今日: 0, 明天: 1, 明日: 1, 後天: 2, 后天: 2, 大後天: 3, 大后天: 3 };
  for (const [word, offset] of Object.entries(relativeMap)) {
    if (!text.includes(word)) continue;
    if (!options.referenceDate) {
      addIssue(issues, 'missing-reference-date', '「明天」等相對日期需要這則訊息的日期，請補上後再確認。', word);
      continue;
    }
    const date = DateTime.fromISO(options.referenceDate, { zone: 'UTC' }).plus({ days: offset });
    if (date >= DateTime.fromISO(options.startDate, { zone: 'UTC' }) && date <= DateTime.fromISO(options.endDate, { zone: 'UTC' })) dates.push(date.toISODate()!);
    else addIssue(issues, 'date-outside-range', '日期不在這次統計範圍內。', word);
  }

  if (/下下週|下下周|下週|下周|這週|這周|本週|本周/.test(text)) {
    if (!options.referenceDate) {
      addIssue(issues, 'missing-reference-date', '「下週」等相對日期需要這則訊息的日期，請補上後再確認。', text);
    } else {
      const reference = DateTime.fromISO(options.referenceDate, { zone: 'UTC' });
      const nextWeekOffset = /下下週|下下周/.test(text) ? 14 : /下週|下周/.test(text) ? 7 : 0;
      const matches = [...text.matchAll(new RegExp(weekdayPattern, 'g'))];
      if (matches.length) {
        for (const match of matches) {
          const targetWeekday = weekdayNumber[match[1] ?? '']!;
          const monday = reference.startOf('week').plus({ days: nextWeekOffset });
          const candidate = monday.plus({ days: targetWeekday - 1 });
          if (candidate >= DateTime.fromISO(options.startDate, { zone: 'UTC' }) && candidate <= DateTime.fromISO(options.endDate, { zone: 'UTC' })) dates.push(candidate.toISODate()!);
        }
      }
    }
  }

  const explicitWeekdays = [...text.matchAll(new RegExp(weekdayPattern, 'g'))].map((match) => weekdayNumber[match[1] ?? '']!);
  const specificWeekdays = weekdayDates(text, options);
  if (dates.length === 0 && specificWeekdays.length && !/下下週|下下周|下週|下周|這週|這周|本週|本周/.test(text)) add(specificWeekdays);
  if (dates.length && explicitWeekdays.length) {
    const mismatch = dates.filter((iso) => {
      const weekday = DateTime.fromISO(iso, { zone: 'UTC' }).weekday;
      return !explicitWeekdays.includes(weekday);
    });
    if (mismatch.length) addIssue(issues, 'weekday-mismatch', '日期與文字中的星期不一致，請先確認。', text);
  }

  if (dates.length === 0 && !issues.some((issue) => issue.code === 'missing-reference-date')) {
    const englishDate = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i.test(text);
    if (englishDate) {
      const referenceDate = options.referenceDate ?? options.startDate;
      const parsed = chrono.parse(text, DateTime.fromISO(referenceDate, { zone: options.timeZone }).toJSDate());
      for (const result of parsed) {
        const start = result.start.date();
        const candidate = DateTime.fromJSDate(start, { zone: options.timeZone }).toISODate();
        if (candidate && candidate >= options.startDate && candidate <= options.endDate) dates.push(candidate);
      }
    }
  }

  if (dates.length === 0 && issues.length === 0) addIssue(issues, 'missing-date', '找不到明確日期；請補上日期或訊息參考日期。', text);
  return {
    dates: [...new Set(dates)],
    issues,
    weekdayOnly: dates.length > 0 && explicitWeekdays.length > 0 && !/\d{1,2}\s*[/-]\s*\d{1,2}|\d{1,2}\s*月/.test(text),
    onlyWeekday: /只有|僅限|只限/.test(text) && explicitWeekdays.length > 0,
    exceptWeekday: /除了|除...外|除去/.test(text) && explicitWeekdays.length > 0
  };
}

function parseAtom(atom: TimeAtom, inheritedPeriod?: string, isEnd = false): { minuteOfDay?: number | undefined; meridiem?: 'am' | 'pm' | undefined; issue?: string | undefined } {
  const hour = chineseNumber(atom.raw);
  const minute = atom.minute ? Number(atom.minute) : 0;
  if (hour === undefined || minute > 59) return { issue: 'invalid-time' };
  const clockAlready24Hour = atom.hasColon && !atom.meridiem && (hour >= 13 || atom.period === '中午');
  const period = clockAlready24Hour ? undefined : atom.period || (atom.dayBoundary ? undefined : inheritedPeriod);
  let meridiem: 'am' | 'pm' | undefined;
  if (atom.meridiem) meridiem = atom.meridiem.toLowerCase() as 'am' | 'pm';
  else if (period && /^AM$/i.test(period)) meridiem = 'am';
  else if (period && /^PM$/i.test(period)) meridiem = 'pm';
  else if (period && /凌晨|早上|上午/.test(period)) meridiem = 'am';
  else if (period && /中午|下午|傍晚|晚上|深夜/.test(period)) meridiem = 'pm';

  if (hour === 24 && isEnd && minute === 0 && !atom.half) return { minuteOfDay: 1440, meridiem };
  if (hour > 23 || (hour === 24 && !isEnd)) return { issue: 'invalid-time' };

  let normalizedHour = hour;
  if (meridiem === 'am') {
    if (hour === 12) normalizedHour = 0;
    else if (hour > 12) return { issue: 'invalid-time' };
  } else if (meridiem === 'pm') {
    if (hour < 12) normalizedHour += 12;
    else if (hour > 12) return { issue: 'invalid-time' };
  } else if (!atom.hasColon && hour < 13) {
    return { issue: 'ambiguous-meridiem' };
  }

  return { minuteOfDay: normalizedHour * 60 + minute + (atom.half ? 30 : 0), meridiem };
}

function minuteToAtom(minuteOfDay: number): TimeAtom {
  return { raw: String(Math.floor(minuteOfDay / 60)), minute: String(minuteOfDay % 60).padStart(2, '0'), hasColon: true, dayBoundary: true };
}

function findTimeRanges(text: string, dayWindow: ParserOptions['dayWindow']): { ranges: TimeRange[]; issues: ParseIssue[] } {
  const ranges: TimeRange[] = [];
  const issues: ParseIssue[] = [];
  const pattern = new RegExp(`(${timeAtomSource})\\s*(?:到|至|to|~|-|－)\\s*(${timeAtomSource})`, 'gi');
  for (const match of text.matchAll(pattern)) {
    ranges.push({
      start: { period: match[2] || undefined, raw: match[3]!, minute: match[4] || undefined, half: match[5] || undefined, meridiem: match[6] || undefined, hasColon: /[:：]/.test(match[1]!) },
      end: { period: match[8] || undefined, raw: match[9]!, minute: match[10] || undefined, half: match[11] || undefined, meridiem: match[12] || undefined, hasColon: /[:：]/.test(match[7]!) }
    });
  }
  if (ranges.length === 0) {
    const match = text.match(new RegExp(`(${timeAtomSource})\\s*(後|后|以前|之前|前)`, 'i'));
    if (match) {
      const atom: TimeAtom = { period: match[2] || undefined, raw: match[3]!, minute: match[4] || undefined, half: match[5] || undefined, meridiem: match[6] || undefined, hasColon: /[:：]/.test(match[1]!) };
      ranges.push(match[7] === '後' || match[7] === '后'
        ? { start: atom, end: minuteToAtom(dayWindow.endMinute) }
        : { start: minuteToAtom(dayWindow.startMinute), end: atom });
    }
  }
  return { ranges, issues };
}

function localMillis(date: string, minuteOfDay: number, timeZone: string): number | null {
  const local = DateTime.fromISO(date, { zone: timeZone }).startOf('day').plus({ minutes: minuteOfDay });
  if (!local.isValid) return null;
  if (local.toISODate() !== date || local.hour !== Math.floor(minuteOfDay / 60) || local.minute !== minuteOfDay % 60) return null;
  if (local.getPossibleOffsets().length > 1) return null;
  return local.toMillis();
}

function intervalFor(date: string, startMinute: number, endMinute: number, timeZone: string): { start: number; end: number } | null {
  const start = localMillis(date, startMinute, timeZone);
  const endDate = DateTime.fromISO(date, { zone: 'UTC' }).plus({ days: Math.floor(endMinute / 1440) }).toISODate();
  if (!start || !endDate) return null;
  const end = localMillis(endDate, endMinute % 1440, timeZone);
  return end && end > start ? { start, end } : null;
}

function allDates(options: ParserOptions): string[] {
  const start = DateTime.fromISO(options.startDate, { zone: 'UTC' });
  const end = DateTime.fromISO(options.endDate, { zone: 'UTC' });
  if (!start.isValid || !end.isValid || end < start) return [];
  const result: string[] = [];
  for (let day = start; day <= end; day = day.plus({ days: 1 })) result.push(day.toISODate()!);
  return result;
}

type LegacyParseResult = Omit<ParseResult, 'facts'>;

function parseAvailabilityLegacy(text: string, options: ParserOptions): LegacyParseResult {
  const source = text.trim();
  const normalized = normalize(source);
  const issues: ParseIssue[] = [];
  if (!source) return { intervals: [], issues: [{ code: 'empty', message: '請貼上這位成員的空檔回覆。', source, severity: 'error' }] };
  if (/喔不對|哦不对|不對|不对|更正|改成|我改/.test(normalized)) {
    addIssue(issues, 'correction-review', '訊息包含更正內容，請選擇最後確認的時段。', source);
    return { intervals: [], issues };
  }
  if (/我跟.{1,12}一樣|我和.{1,12}一樣|跟.{1,12}一樣|和.{1,12}一樣/.test(normalized)) {
    addIssue(issues, 'unresolved-reference', '回覆引用了其他成員，請指定要參照的人與其已確認回覆。', source);
    return { intervals: [], issues };
  }
  if (/不是不行|不是不能|只是晚一點|只是晚一点/.test(normalized)) {
    addIssue(issues, 'ambiguous-negation', '這句話有轉折語意，請確認實際可用時段。', source);
    return { intervals: [], issues };
  }

  const dateExtraction = extractDates(normalized, options);
  issues.push(...dateExtraction.issues);
  let dates = dateExtraction.dates;
  const timeText = normalized
    .replace(/\b20\d{2}\s*[/-]\s*\d{1,2}\s*[/-]\s*\d{1,2}\b/g, ' ')
    .replace(/\b(\d{1,2})-(\d{1,2})(?!\s*(?:點|点|時|时))/g, (match, month: string, day: string) => Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31 ? ' ' : match);
  const timeResult = findTimeRanges(timeText, options.dayWindow);
  issues.push(...timeResult.issues);

  const possible = /可能|也許|或許|應該可以|应该可以|看情況|看情况|不確定|不确定/.test(normalized);
  const positiveText = normalized.replace(/不(?:可以|行|方便|能)|不能|沒(?:空|辦法)|没(?:空|办法)|無法|无法|有事/gu, ' ');
  const available = /有空|可以|都行|皆可|均可|才行|方便|有時間|有时间|可參加|可参加|沒問題|没问题|能去|能參加|能参加|能配合|有檔期|有档期|(?:\bOK\b|(?<=\d)OK\b|\bavailable\b|(?<=\d)available\b)/i.test(positiveText)
    || /(?<=\d)(?:可|能)(?=$|[\s,.!?，。])/u.test(positiveText)
    || /(?:^|[\s,，])(?:可|能)(?=$|[\s,.!?，。])/u.test(positiveText);
  const unavailable = /沒空|没空|不可以|不行|不方便|有事|無法|无法|不能|沒辦法|没办法/.test(normalized);
  const only = dateExtraction.onlyWeekday;
  const except = dateExtraction.exceptWeekday;
  let status: AvailabilityInterval['status'] = possible ? 'possible' : unavailable && !available ? 'unavailable' : 'available';
  const dateNeedsReview = issues.some((issue) => issue.code === 'weekday-mismatch' || issue.code === 'ambiguous-year');
  let confirmed = !possible && !dateNeedsReview;
  if (possible) {
    confirmed = false;
    addIssue(issues, 'possible-availability', '這段回覆只表示可能有空，確認前不會計入共同空檔。', source);
  } else if (available && unavailable) {
    confirmed = false;
    status = 'possible';
    addIssue(issues, 'conflicting-intent', '同一句包含有空與沒空的說法，請先確認。', source);
  } else if (!available && !unavailable && !/全天|整天|全日|只有|僅限|只限|除了|除去/.test(normalized)) {
    addIssue(issues, 'unclear-intent', '找不到明確的有空或沒空表達，請校對原文。', source);
    return { intervals: [], issues };
  }

  const daypart = /凌晨|早上|上午|中午|下午|傍晚|晚上|深夜/.exec(normalized)?.[0];
  const daypartMinutes: Record<string, [number, number]> = {
    凌晨: [0, 300], 早上: [420, 720], 上午: [480, 720], 中午: [690, 810], 下午: [780, 1080], 傍晚: [1020, 1140], 晚上: [1080, 1380], 深夜: [1380, 1560]
  };
  const clockAtom = minuteToAtom;
  let timeRanges = timeResult.ranges;
  if (!timeRanges.length && daypart) {
    status = 'possible';
    confirmed = false;
    addIssue(issues, 'daypart-review', '這是模糊時段，請先確認具體時間再計入共同空檔。', source);
    const [start, end] = daypartMinutes[daypart]!;
    timeRanges = end <= 1440
      ? [{ start: clockAtom(start), end: clockAtom(end) }]
      : [{ start: clockAtom(start), end: { ...clockAtom(end - 1440), period: '凌晨' } }];
  }
  if (!timeRanges.length && /全天|整天|全日/.test(normalized)) {
    timeRanges = [{ start: clockAtom(0), end: { raw: '24', minute: '00', hasColon: true } }];
  }
  if (!timeRanges.length && unavailable && dates.length) {
    timeRanges = [{ start: clockAtom(0), end: { raw: '24', minute: '00', hasColon: true } }];
  }
  if (!timeRanges.length && available && (only || except)) {
    timeRanges = [{ start: clockAtom(options.dayWindow.startMinute), end: clockAtom(options.dayWindow.endMinute) }];
  }
  if (!timeRanges.length && available && dates.length && /都可以|都行|全天|整天|全日/.test(normalized)) {
    timeRanges = [{ start: clockAtom(options.dayWindow.startMinute), end: clockAtom(options.dayWindow.endMinute) }];
  }
  if (!dates.length && only) dates = weekdayDates(normalized, options);
  if (!timeRanges.length) {
    addIssue(issues, 'missing-time', '找不到明確時段；請補充開始與結束時間。', source);
    return { intervals: [], issues };
  }
  if (!dates.length) return { intervals: [], issues };

  const intervals: AvailabilityInterval[] = [];
  const selectedDateSet = new Set(dates);
  if (except && timeRanges.length && dates.length) {
    const excluded = new Set(dates);
    dates = allDates(options).filter((date) => !excluded.has(date));
    status = 'available';
    confirmed = true;
  } else if (only && dates.length) {
    const selected = new Set(dates);
    for (const date of allDates(options).filter((candidate) => !selected.has(candidate))) {
      const from = intervalFor(date, options.dayWindow.startMinute, options.dayWindow.endMinute, options.timeZone);
      if (from) intervals.push({ ...from, status: 'unavailable', confirmed: true, source });
    }
  }

  for (const range of timeRanges) {
    const start = parseAtom(range.start, undefined, false);
    const end = parseAtom(range.end, range.start.period || range.start.meridiem?.toUpperCase(), true);
    if (start.issue || end.issue || start.minuteOfDay === undefined || end.minuteOfDay === undefined) {
      const code = start.issue ?? end.issue ?? 'invalid-time';
      addIssue(issues, code, code === 'ambiguous-meridiem' ? '時間缺少上午或下午資訊，請選擇正確時段。' : '時間格式無效，請修正後再試。', source, code === 'invalid-time' ? 'error' : 'review');
      continue;
    }
    let startMinute = start.minuteOfDay;
    let endMinute = end.minuteOfDay;
    if (endMinute < startMinute) {
      if (options.allowCrossMidnight && /凌晨|深夜/.test(range.end.period ?? '')) endMinute += 1440;
      else {
        addIssue(issues, 'cross-midnight-review', '結束時間早於開始時間；請確認是否跨午夜。', source);
        continue;
      }
    }
    if (endMinute <= startMinute) {
      addIssue(issues, 'invalid-time-range', '結束時間必須晚於開始時間。', source, 'error');
      continue;
    }
    if (endMinute > 1440 && !options.allowCrossMidnight) {
      addIssue(issues, 'cross-midnight-review', '此時段跨越午夜，請先允許跨日安排。', source);
      continue;
    }
    for (const date of dates) {
      const interval = intervalFor(date, startMinute, endMinute, options.timeZone);
      if (!interval) {
        addIssue(issues, 'invalid-timezone-time', '這個時間在所選時區不存在或有歧義，請手動確認。', source);
        continue;
      }
      intervals.push({ ...interval, status, confirmed, source, ...(normalized.includes('最好不要') || normalized.includes('最好避開') || normalized.includes('最好避开') ? { preference: -1 } : {}) });
    }
  }

  if (intervals.length === 0 && !issues.length) addIssue(issues, 'unparsed', '無法可靠解讀這段回覆，請手動新增時段。', source);
  if (selectedDateSet.size > 0 && dateExtraction.issues.some((issue) => issue.severity === 'error')) return { intervals: [], issues };
  return { intervals, issues };
}

function expandMonthDateList(text: string): string[] | undefined {
  const match = /(?<!\d)(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(?:以下(?:的)?日期|下列日期|日期)\s*((?:\d{1,2}\s*[,，、]\s*)+\d{1,2})\s*(?:日|號|号)?\s*(?:的)?/u.exec(text);
  if (!match || match.index === undefined) return undefined;
  const prefix = text.slice(0, match.index).replace(/([:：])\s*$/u, '$1 ');
  const suffix = text.slice(match.index + match[0].length);
  const year = match[1] ? `${match[1]}/` : '';
  const month = Number(match[2]);
  const days = match[3]!.match(/\d{1,2}/g) ?? [];
  if (month < 1 || month > 12 || days.length < 2) return undefined;
  return days.map((day) => `${prefix}${year}${month}/${Number(day)} ${suffix}`.trim());
}

type BareDayList = { statements: string[]; unresolvedDays: number[]; resolvedDates: string[] };

function expandBareDayList(text: string, context: ParseContext): BareDayList | undefined {
  if (/\d{1,2}\s*[/-]\s*\d{1,2}|\d{1,2}\s*月|\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/iu.test(text)) return undefined;
  const match = /(?<!\d)(\d{1,2}(?:\s*[,，、]\s*\d{1,2})+)(?:\s*(?:日|號|号))?/u.exec(text);
  if (!match || match.index === undefined) return undefined;
  const days = (match[1]!.match(/\d{1,2}/g) ?? []).map(Number);
  const resolvedDates: string[] = [];
  const unresolvedDays: number[] = [];
  for (const day of days) {
    const matches = dateForDayNumber(day, context);
    if (matches.length === 1) resolvedDates.push(matches[0]!);
    else unresolvedDays.push(day);
  }
  const prefix = text.slice(0, match.index);
  const suffix = text.slice(match.index + match[0].length).trim();
  const statements = [...new Set(resolvedDates)].map((date) => `${prefix}${date} ${suffix}`.trim());
  return { statements, unresolvedDays: [...new Set(unresolvedDays)], resolvedDates: [...new Set(resolvedDates)] };
}

function listDates(options: ParserOptions): string[] {
  const start = DateTime.fromISO(options.startDate, { zone: 'UTC' });
  const end = DateTime.fromISO(options.endDate, { zone: 'UTC' });
  if (!start.isValid || !end.isValid || end < start) return [];
  const result: string[] = [];
  for (let date = start; date <= end; date = date.plus({ days: 1 })) result.push(date.toISODate()!);
  return result;
}

function datesForFact(text: string, options: ParserOptions): string[] {
  return extractDates(normalize(text), options).dates;
}

function personalLimit(text: string): number | undefined {
  const match = /(?:最多(?:只能)?(?:待|參加|参加)?|只能(?:待|參加|参加)|不超過|不超过)\s*(\d{1,3}|[零〇一二三四五六七八九十兩两]+)\s*(小時|小时|時|时|分鐘|分钟|分)?/u.exec(text);
  if (!match) return undefined;
  const amount = chineseNumber(match[1]!);
  if (amount === undefined) return undefined;
  return /分鐘|分钟|分/.test(match[2] ?? '') ? amount : amount * 60;
}

function factForInterval(interval: AvailabilityInterval, context: ParseContext, source: string, span: { start: number; end: number }, limit?: number): SemanticFact {
  const date = DateTime.fromMillis(interval.start, { zone: context.timeZone }).toISODate();
  return {
    ...(context.participantId ? { participantId: context.participantId } : {}),
    ...(context.participantName ? { participantName: context.participantName } : {}),
    source,
    sourceSpan: span,
    dateScope: date ? [date] : [],
    status: interval.status,
    start: interval.start,
    end: interval.end,
    ...(limit !== undefined ? { maxDurationMinutes: limit } : {}),
    certainty: interval.confirmed && interval.status !== 'possible' ? 'explicit' : 'unresolved',
    unresolvedFields: interval.confirmed && interval.status !== 'possible' ? [] : ['availability']
  };
}

function issueFacts(issues: ParseIssue[], text: string, context: ParseContext): SemanticFact[] {
  const dates = datesForFact(text, context);
  const limit = personalLimit(text);
  return issues
    .filter((issue) => issue.severity !== 'error')
    .map((issue) => ({
      ...(context.participantId ? { participantId: context.participantId } : {}),
      ...(context.participantName ? { participantName: context.participantName } : {}),
      source: issue.source || text,
      sourceSpan: { start: 0, end: text.length },
      dateScope: dates,
      status: 'possible' as const,
      certainty: 'unresolved' as const,
      ...(limit !== undefined ? { maxDurationMinutes: limit } : {}),
      unresolvedFields: issue.code === 'missing-date'
        ? ['date']
        : issue.code.includes('time') || issue.code.includes('daypart') || issue.code.includes('meridiem')
          ? ['startTime', 'endTime']
          : ['availability']
    }));
}

function timeAfterOne(text: string, context: ParseContext): { hour?: number; unresolved: boolean } {
  const match = /(?<!\d)(\d{1,2})\s*點\s*(?:以後|以後|後|后)/u.exec(text);
  if (!match) return { unresolved: false };
  const hour = Number(match[1]);
  if (hour >= 13 && hour <= 23) return { hour, unresolved: false };
  if (hour === 0 || hour === 12) return { hour, unresolved: false };
  const am = hour % 12;
  const pm = am + 12;
  const start = context.dayWindow.startMinute;
  const end = context.dayWindow.endMinute;
  const amInWindow = am * 60 >= start && am * 60 < end;
  const pmInWindow = pm * 60 >= start && pm * 60 < end;
  if (pmInWindow && !amInWindow) return { hour: pm, unresolved: false };
  if (amInWindow && !pmInWindow) return { hour: am, unresolved: false };
  return { unresolved: true };
}

function splitClauses(text: string): string[] {
  const explicitClauseBoundary = /[,，](?=\s*(?:但|不過|不过|可是|然而|20\d{2}\s*[/-]\s*\d|\d{1,2}\s*[/-]\s*\d{1,2}|\d{1,2}\s*月\s*\d))/u;
  return text
    .split(explicitClauseBoundary)
    .flatMap((piece) => piece.split(/[;；。]+|(?=\s*(?:但|不過|不过|可是|然而))/u))
    .map((clause) => clause.replace(/^\s*(?:但|不過|不过|可是|然而)\s*/u, '').trim())
    .filter(Boolean);
}

function dateToken(text: string): string | undefined {
  return /(?:20\d{2}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}|\d{1,2}月\d{1,2}(?:日|號|号)?|今天|今日|明天|明日|後天|后天)/u.exec(text)?.[0];
}

function inferAfterPeriod(text: string, context: ParseContext): { text: string; unresolved: boolean } {
  if (!/(?<!\d)\d{1,2}點\s*(?:以後|後|后)/u.test(text)) return { text, unresolved: false };
  const parsed = timeAfterOne(text, context);
  if (parsed.unresolved) return { text, unresolved: true };
  if (parsed.hour === undefined) return { text, unresolved: false };
  const hourText = new RegExp(`(?<!\\d)${Number(/(?<!\d)(\d{1,2})\s*點/.exec(text)?.[1] ?? 0)}點`);
  const token = hourText.exec(text)?.[0];
  if (!token) return { text, unresolved: false };
  const prefix = parsed.hour >= 12 ? (parsed.hour === 12 ? '中午' : '下午') : '上午';
  return { text: text.replace(token, `${prefix}${token}`), unresolved: false };
}

function ambiguousDaypart(text: string): boolean {
  return /(?:凌晨|早上|上午|中午|下午|傍晚|晚上|深夜)\s*(?:到|至|~|～|－|-)\s*(?:凌晨|早上|上午|中午|下午|傍晚|晚上|深夜)/u.test(text)
    && !/\d\s*(?:點|点|時|时|:)/u.test(text);
}

function dateForDayNumber(day: number, options: ParserOptions): string[] {
  return listDates(options).filter((date) => DateTime.fromISO(date, { zone: 'UTC' }).day === day);
}

function analyzeDateException(text: string, context: ParseContext): ParseResult | undefined {
  const match = /(?:目前)?\s*(\d{1,2})(?:日|號|号)?\s*(?:不行|沒空|没空|不可以|不能|不方便)\s*(?:，|,|；|;|\s)+\s*(\d{1,2})[.．點点]\s*(?:以後|以後|後|后)\s*(?:都可以|都行|可以|有空)?/u.exec(text);
  const excludedDay = match?.[1]
    ?? /(?:除了|除)\s*(\d{1,2})(?:日|號|号)?\s*(?:(?:以外|之外)[,，\s]*)?(?:(?:其餘|其余|其他|剩下的)?\s*(?:日期|日子)?\s*)?都(?:可以|行)/u.exec(text)?.[1]
    ?? /(\d{1,2})(?:日|號|号)?\s*(?:不行|沒空|没空|不可以|不能|不方便)[,，\s]+(?:其餘|其余|其他|剩下的)(?:日期|日子)?\s*都(?:可以|行)/u.exec(text)?.[1];
  if (!excludedDay) return undefined;
  const blockedDates = dateForDayNumber(Number(excludedDay), context);
  if (blockedDates.length !== 1) return undefined;
  const intervals: AvailabilityInterval[] = [];
  const unavailable = intervalFor(blockedDates[0]!, 0, 1440, context.timeZone);
  if (unavailable) intervals.push({ ...unavailable, status: 'unavailable', confirmed: true, source: text });
  const startMinute = match ? timeAfterOne(`${Number(match[2])}點後`, context) : { hour: context.dayWindow.startMinute, unresolved: false };
  if (startMinute.unresolved || startMinute.hour === undefined) {
    const issue: ParseIssue = { code: 'ambiguous-meridiem', message: '「1點後」可能是凌晨或下午，請先確認。', source: text, severity: 'review' };
    const busy = intervalFor(blockedDates[0]!, 0, 1440, context.timeZone);
    const intervals: AvailabilityInterval[] = busy ? [{ ...busy, status: 'unavailable', confirmed: true, source: text }] : [];
    const fact: SemanticFact = {
      ...(context.participantId ? { participantId: context.participantId } : {}),
      ...(context.participantName ? { participantName: context.participantName } : {}),
      source: text,
      sourceSpan: { start: 0, end: text.length }, dateScope: listDates(context).filter((date) => date !== blockedDates[0]), status: 'possible', certainty: 'unresolved', unresolvedFields: ['startTime']
    };
    return { intervals, issues: [issue], facts: [...intervals.map((interval) => factForInterval(interval, context, text, { start: 0, end: text.length })), fact] };
  }
  const start = match ? startMinute.hour * 60 : context.dayWindow.startMinute;
  for (const date of listDates(context)) {
    if (date === blockedDates[0]) continue;
    const available = intervalFor(date, start, context.dayWindow.endMinute, context.timeZone);
    if (available) intervals.push({ ...available, status: 'available', confirmed: true, source: text });
  }
  return { intervals, issues: [], facts: intervals.map((interval) => factForInterval(interval, context, text, { start: 0, end: text.length })) };
}

/** Analyze availability in the selected range, retaining unresolved facts for review. */
export function analyzeAvailability(text: string, context: ParseContext): ParseResult {
  const source = text.trim();
  if (!source) {
    const parsed = parseAvailabilityLegacy(source, context);
    return { ...parsed, facts: [] };
  }

  const normalized = normalize(source);
  const correctionMarker = /(?:喔不對|哦不对|更正|不對|不对|改成|我改)/u.exec(normalized);
  if (correctionMarker?.index !== undefined) {
    const correction = normalized.slice(correctionMarker.index + correctionMarker[0].length).replace(/^[,，;；\s]+/u, '').trim();
    const reference = dateToken(normalized.slice(0, correctionMarker.index));
    const clearCorrection = /(?:\d|早上|上午|中午|下午|晚上|傍晚).*(?:到|至|~|-|以前|之前|後|后)/u.test(correction)
      && /有空|可以|方便|才行|不行|沒空|没空|有事|不能|不方便/u.test(correction)
      && !/可能|不確定|不确定|看情況|看情况/u.test(correction);
    if (clearCorrection && (reference || context.referenceDate)) {
      const corrected = analyzeAvailability(`${reference ? `${reference} ` : ''}${correction}`, context);
      return {
        intervals: corrected.intervals.map((interval) => ({ ...interval, source })),
        issues: corrected.issues,
        facts: corrected.facts.map((fact) => ({ ...fact, source, sourceSpan: { start: 0, end: source.length } }))
      };
    }
  }
  const exception = analyzeDateException(normalized, context);
  if (exception) return exception;

  const monthList = expandMonthDateList(normalized);
  const bareDayList = monthList ? undefined : expandBareDayList(normalized, context);
  const statements = monthList ?? bareDayList?.statements ?? [normalized];
  if (statements.length > 0 && statements.every(ambiguousDaypart)) {
    const dates = [...new Set(statements.flatMap((statement) => datesForFact(statement.replace(/^[^0-9:：\r\n][^:：\r\n]{0,20}[:：]\s*/u, ''), context)))];
    const issues: ParseIssue[] = [{
      code: 'ambiguous-daypart-range',
      message: '「下午到晚上」缺少明確的開始與結束時間，請補上時間後再計入。',
      source,
      severity: 'review'
    }];
    const unresolvedFields = ['startTime', 'endTime'];
    if (bareDayList?.unresolvedDays.length) {
      issues.push({ code: 'ambiguous-date-list', message: `日期 ${bareDayList.unresolvedDays.join('、')} 在所選範圍內不唯一，請補上月份。`, source, severity: 'review' });
      unresolvedFields.push('date');
    }
    const fact: SemanticFact = {
      ...(context.participantId ? { participantId: context.participantId } : {}),
      ...(context.participantName ? { participantName: context.participantName } : {}),
      source,
      sourceSpan: { start: 0, end: source.length },
      dateScope: dates,
      status: 'possible',
      certainty: 'unresolved',
      unresolvedFields
    };
    return { intervals: [], issues, facts: [fact] };
  }

  const clauses = statements.flatMap(splitClauses);
  let inheritedDate: string | undefined;
  const intervals: AvailabilityInterval[] = [];
  const issues: ParseIssue[] = [];
  const facts: SemanticFact[] = [];
  for (const originalClause of clauses) {
    const token = dateToken(originalClause);
    if (token) inheritedDate = token;
    const clause = token || !inheritedDate ? originalClause : `${inheritedDate} ${originalClause}`;
    const period = inferAfterPeriod(clause, context);
    const parsed = parseAvailabilityLegacy(period.text, context);
    intervals.push(...parsed.intervals);
    issues.push(...parsed.issues);
    const limit = personalLimit(clause);
    facts.push(...parsed.intervals.map((interval) => factForInterval(interval, context, source, { start: 0, end: source.length }, limit)));
    if (period.unresolved) {
      issues.push({ code: 'ambiguous-meridiem', message: '「1點後」需要確認是凌晨或下午；也請確認適用的結束時間。', source: originalClause, severity: 'review' });
      facts.push({
        ...(context.participantId ? { participantId: context.participantId } : {}),
        ...(context.participantName ? { participantName: context.participantName } : {}),
        source: originalClause,
        sourceSpan: { start: 0, end: source.length },
        dateScope: datesForFact(clause, context),
        status: 'possible', certainty: 'unresolved', unresolvedFields: ['startTime', 'endTime']
      });
    }
    facts.push(...issueFacts(parsed.issues, clause, context));
  }
  if (bareDayList?.unresolvedDays.length) {
    const issue: ParseIssue = { code: 'ambiguous-date-list', message: `日期 ${bareDayList.unresolvedDays.join('、')} 在所選範圍內不唯一，請補上月份。`, source, severity: 'review' };
    issues.push(issue);
    facts.push({
      ...(context.participantId ? { participantId: context.participantId } : {}),
      ...(context.participantName ? { participantName: context.participantName } : {}),
      source, sourceSpan: { start: 0, end: source.length }, dateScope: bareDayList.resolvedDates,
      status: 'possible', certainty: 'unresolved', unresolvedFields: ['date']
    });
  }
  const uniqueIssues = [...new Map(issues.map((issue) => [`${issue.code}:${issue.message}:${issue.source}`, issue])).values()];
  const uniqueIntervals = [...new Map(intervals.map((interval) => [`${interval.start}:${interval.end}:${interval.status}:${interval.confirmed}`, interval])).values()];
  return { intervals: uniqueIntervals, issues: uniqueIssues, facts };
}

/** Compatibility entry point for existing callers. */
export function parseAvailability(text: string, options: ParserOptions): ParseResult {
  return analyzeAvailability(text, options);
}
