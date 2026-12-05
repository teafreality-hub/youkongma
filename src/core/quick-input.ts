import { DateTime } from 'luxon';

type DateToken = { year?: number; month: number; day: number };

export type QuickInputResult =
  | { ok: true; transcript: string; startDate: string; endDate: string }
  | { ok: false; message: string };

const dateTokenPattern = /(?<!\d)(?:(20\d{2})[/-])?(\d{1,2})[/-](\d{1,2})(?!\d)|(?<!\d)(?:(20\d{2})年)?(\d{1,2})月(\d{1,2})日?/g;
const rangeSeparator = /(?:~|～|〜|至|到|–|—|－|-)/;
const headerLabel = /^(?:統計範圍|统计范围|日期範圍|日期范围|統計期間|统计期间|範圍|范围|期間|期间)\s*[:：]?\s*/;

function readDateTokens(text: string): DateToken[] {
  const tokens: DateToken[] = [];
  for (const match of text.matchAll(dateTokenPattern)) {
    const year = match[1] ?? match[4];
    const month = match[2] ?? match[5];
    const day = match[3] ?? match[6];
    if (month && day) tokens.push({ ...(year ? { year: Number(year) } : {}), month: Number(month), day: Number(day) });
  }
  return tokens;
}

function asDate(token: DateToken, year: number): DateTime | null {
  const value = DateTime.fromObject({ year, month: token.month, day: token.day }, { zone: 'UTC' });
  return value.isValid && value.year === year && value.month === token.month && value.day === token.day ? value : null;
}

function isWithinSupportedRange(start: DateTime, end: DateTime): boolean {
  return end >= start && end.diff(start, 'days').days <= 365;
}

function resolveHeaderRange(tokens: DateToken[], today: DateTime): [DateTime, DateTime] | null {
  if (tokens.length !== 2) return null;
  const [first, second] = tokens;
  if (!first || !second) return null;

  let startYear = first.year ?? second.year ?? today.year;
  let endYear = second.year ?? first.year ?? today.year;
  if (!first.year && !second.year && (second.month < first.month || (second.month === first.month && second.day < first.day))) endYear += 1;
  if (first.year && !second.year && (second.month < first.month || (second.month === first.month && second.day < first.day))) endYear = startYear + 1;
  if (!first.year && second.year && (first.month > second.month || (first.month === second.month && first.day > second.day))) startYear = endYear - 1;

  let start = asDate(first, startYear);
  let end = asDate(second, endYear);
  if (!start || !end) return null;
  if (!first.year && !second.year && end < today) {
    startYear += 1;
    endYear += 1;
    start = asDate(first, startYear);
    end = asDate(second, endYear);
    if (!start || !end) return null;
  }
  return isWithinSupportedRange(start, end) ? [start, end] : null;
}

function inferRange(tokens: DateToken[], today: DateTime): [DateTime, DateTime] | null {
  if (!tokens.length) return null;
  let year = today.year;
  const dates: DateTime[] = [];
  let previousMonth = tokens[0]!.month;
  for (const token of tokens) {
    if (token.year !== undefined) year = token.year;
    else if (dates.length && (token.month < previousMonth || (token.month === previousMonth && token.day < (tokens[dates.length - 1]?.day ?? 0)))) year += 1;
    const date = asDate(token, year);
    if (!date) return null;
    dates.push(date);
    previousMonth = token.month;
  }

  if (tokens.every((token) => token.year === undefined) && dates.at(-1)! < today) {
    const nextYearDates = tokens.map((token) => asDate(token, year + 1));
    if (nextYearDates.some((date) => !date)) return null;
    dates.splice(0, dates.length, ...nextYearDates as DateTime[]);
  }

  const ordered = [...dates].sort((left, right) => left.toMillis() - right.toMillis());
  const start = ordered[0]!;
  const end = ordered.at(-1)!;
  return isWithinSupportedRange(start, end) ? [start, end] : null;
}

function isoPair(pair: [DateTime, DateTime]): { startDate: string; endDate: string } {
  return { startDate: pair[0].toISODate()!, endDate: pair[1].toISODate()! };
}

export function resolveQuickInput(input: string, todayISO: string): QuickInputResult {
  const today = DateTime.fromISO(todayISO, { zone: 'UTC' });
  if (!today.isValid) return { ok: false, message: '無法確認今天日期，請檢查裝置日期設定。' };

  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const headerIndex = lines.findIndex((line) => {
    const withoutLabel = line.trim().replace(headerLabel, '');
    const tokens = readDateTokens(withoutLabel);
    return (headerLabel.test(line.trim()) || /^\s*\d{1,4}[/-]\d{1,2}(?:[年月]\d{1,2}日?)?\s*(?:~|～|〜|至|到|–|—|－|-)\s*\d{1,4}[/-]\d{1,2}(?:[年月]\d{1,2}日?)?\s*$/.test(line))
      && tokens.length === 2 && rangeSeparator.test(withoutLabel);
  });

  if (headerIndex >= 0) {
    const header = lines[headerIndex]!.trim().replace(headerLabel, '');
    const pair = resolveHeaderRange(readDateTokens(header), today);
    if (!pair) return { ok: false, message: '日期範圍格式無效、日期不存在，或範圍超過 366 天。' };
    const transcript = lines.filter((_, index) => index !== headerIndex).join('\n').trim();
    if (!transcript) return { ok: false, message: '請在日期範圍下方貼上大家的回覆。' };
    return { ok: true, transcript, ...isoPair(pair) };
  }

  const tokens = readDateTokens(input);
  const pair = inferRange(tokens, today);
  if (!pair) {
    return { ok: false, message: tokens.length ? '找不到有效日期或日期範圍超過 366 天，請確認日期。' : '請在第一行加上「統計範圍：12/21～12/31」，或在每則回覆中寫明日期。' };
  }
  return { ok: true, transcript: input.trim(), ...isoPair(pair) };
}
