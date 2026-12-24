// Civil dates and minutes are used here. Intervals are half-open [start, end).
export const DEFAULT_DAYPARTS = {
  凌晨: [0, 360], 早上: [480, 720], 上午: [480, 720], 中午: [720, 780],
  下午: [780, 1080], 晚上: [1080, 1320], 夜晚: [1080, 1320], 晚: [1080, 1320]
};

const DAY_MS = 86400000;
const normalize = (text) => text.normalize('NFKC').replace(/\r\n?/g, '\n').trim();

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function datesInRange(start, end) {
  if (!validDate(start) || !validDate(end)) throw new Error('請填寫有效的開始與結束日期。');
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  const count = (to - from) / DAY_MS + 1;
  if (count < 1 || count > 366) throw new Error('日期範圍須為 1 至 366 天。');
  return Array.from({ length: count }, (_, index) => new Date(from + index * DAY_MS).toISOString().slice(0, 10));
}

// A header must be a name followed by a colon. Time and date lines remain with the current person.
export function splitTranscript(input) {
  const people = [];
  const unassigned = [];
  const rangeHints = [];
  let current = null;
  const reserved = /^(?:凌晨|早上|上午|中午|下午|晚上|夜晚|晚|時間|日期|統計範圍|活動範圍|日期範圍)$/;
  for (const raw of normalize(input).split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const range = line.match(/^(?:統計範圍|日期範圍|活動範圍)\s*:?\s*(\d{1,2}\/\d{1,2})\s*(?:~|至|到|-)\s*(\d{1,2}\/\d{1,2})$/);
    if (range) { rangeHints.push([range[1], range[2]]); continue; }
    const header = line.match(/^([\p{L}][\p{L}\p{M}·._-]{0,19})\s*:\s*(.*)$/u);
    if (header && !reserved.test(header[1])) {
      current = people.find((person) => person.name.toLocaleLowerCase() === header[1].toLocaleLowerCase());
      if (!current) { current = { name: header[1], text: '' }; people.push(current); }
      if (header[2]) current.text += `${current.text ? '\n' : ''}${header[2]}`;
    } else if (current) {
      current.text += `${current.text ? '\n' : ''}${line}`;
    } else {
      unassigned.push(line);
    }
  }
  return { people, unassigned, rangeHints };
}

function resolveDay(day, dates) {
  const matches = dates.filter((date) => Number(date.slice(8)) === day);
  if (matches.length !== 1) throw new Error(matches.length ? `${day} 號在範圍內出現多次，請補月份。` : `${day} 號不在統計範圍內。`);
  return matches[0];
}

function resolveMonthDay(month, day, year, dates) {
  const matches = dates.filter((date) => Number(date.slice(5, 7)) === month && Number(date.slice(8)) === day
    && (year === undefined || Number(date.slice(0, 4)) === year));
  if (matches.length !== 1) throw new Error('日期不在範圍內或年份不明，請填完整日期。');
  return matches[0];
}

function readDates(line, dates) {
  let rest = line;
  const selected = [];
  let match = rest.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?!\d)/);
  if (match) {
    selected.push(resolveMonthDay(Number(match[2]), Number(match[3]), Number(match[1]), dates));
  } else {
    match = rest.match(/^(\d{1,2})[/-](\d{1,2})(?!\d)/) ?? rest.match(/^(\d{1,2})月(\d{1,2})(?:日|號)?(?!\d)/);
    if (match) selected.push(resolveMonthDay(Number(match[1]), Number(match[2]), undefined, dates));
  }
  if (match) {
    rest = rest.slice(match[0].length);
  } else {
    match = rest.match(/^(\d{1,2})(?:號|日)?(?![\d:/點.])/);
    if (!match) throw new Error('找不到日期開頭，請填例如 25號 或 12/25。');
    const first = Number(match[1]);
    selected.push(resolveDay(first, dates));
    rest = rest.slice(match[0].length);
    const range = rest.match(/^\s*(?:~|至|到|-)\s*(\d{1,2})(?:號|日)?(?![\d:/點.])/);
    if (range) {
      const last = Number(range[1]);
      if (last < first) throw new Error('跨月日期範圍請逐日填寫完整日期。');
      for (let day = first + 1; day <= last; day += 1) selected.push(resolveDay(day, dates));
      rest = rest.slice(range[0].length);
    }
  }
  while (true) {
    const next = rest.match(/^(?:\s*[,、]\s*|\s+)(\d{1,2})(?:號|日)?(?![\d:/點.])/);
    if (!next) break;
    selected.push(resolveDay(Number(next[1]), dates));
    rest = rest.slice(next[0].length);
  }
  return { dates: [...new Set(selected)], body: rest.trim().replace(/^[,、]\s*/, '') };
}

function chineseNumber(value) {
  if (/^\d+$/.test(value)) return Number(value);
  const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (value.includes('十')) {
    const [tens, ones] = value.split('十');
    return (tens ? digits[tens] ?? NaN : 1) * 10 + (ones ? digits[ones] ?? NaN : 0);
  }
  return digits[value] ?? NaN;
}

function readClock(value, inheritedPeriod = '') {
  const periodMatch = value.match(/^(凌晨|早上|上午|中午|下午|晚上|晚)/);
  const period = periodMatch?.[1] ?? inheritedPeriod;
  const clock = value.slice(periodMatch?.[0].length ?? 0).trim();
  const colon = clock.match(/^(\d{1,2}):(\d{2})$/);
  const words = clock.match(/^([\d零〇一二兩两三四五六七八九十]{1,3})(?:點|点|時|时)(?:(半)|([\d零〇一二兩两三四五六七八九十]{1,3})(?:分)?)?$/);
  if (!colon && !words) return null;
  let hour = colon ? Number(colon[1]) : chineseNumber(words[1]);
  const minute = colon ? Number(colon[2]) : words[2] ? 30 : words[3] ? chineseNumber(words[3]) : 0;
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59 || hour < 0 || hour > 24) return null;
  if (!period && !colon && hour > 0 && hour <= 12) return null;
  if (period && ((/^(?:晚上|晚)$/.test(period) && (hour === 0 || hour === 12)) || (period === '下午' && hour === 0))) return null;
  if (period && hour <= 12) {
    if (/^(?:下午|晚上|晚)$/.test(period)) hour = hour % 12 + 12;
    else if (period === '中午' && hour < 11) hour += 12;
    else if (/^(?:凌晨|早上|上午)$/.test(period) && hour === 12) hour = 0;
  }
  if (hour === 24 && minute !== 0) return null;
  return { minute: hour * 60 + minute, period };
}

function readTime(body, hasIntent, dayparts) {
  const text = body.replace(/\s+/g, '');
  if (!text) return hasIntent ? { start: 0, end: 1440, certainty: 'explicit' } : null;
  if (/^(?:全天|整天|全日)$/.test(text)) return { start: 0, end: 1440, certainty: 'explicit' };
  const part = text.match(/^(凌晨|早上|上午|中午|下午|晚上|夜晚|晚)(?:(?:到|至|~|–|-)(凌晨|早上|上午|中午|下午|晚上|夜晚|晚))?$/);
  if (part) {
    const start = dayparts[part[1]]?.[0];
    const end = dayparts[part[2] ?? part[1]]?.[1];
    return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= 1440 && end > start
      ? { start, end, certainty: 'suggested' } : null;
  }
  const bound = text.match(/^(.+?)(以後|之後|後|以前|之前|前)$/);
  if (bound) {
    const clock = readClock(bound[1]);
    if (!clock) return null;
    const after = /後$/.test(bound[2]);
    const start = after ? clock.minute : 0;
    const end = after ? 1440 : clock.minute;
    return end > start ? { start, end, certainty: 'explicit' } : null;
  }
  const range = text.match(/^(.+?)(?:到|至|~|–|—|-)(.+)$/);
  if (range) {
    const start = readClock(range[1]);
    const end = start && readClock(range[2], start.period);
    if (start && end && end.minute > start.minute) return { start: start.minute, end: end.minute, certainty: 'explicit' };
  }
  return null;
}

export function parseParticipant(input, startDate, endDate, dayparts = DEFAULT_DAYPARTS) {
  const dates = datesInRange(startDate, endDate);
  const clauses = normalize(input).replace(/(?<!^)(?=(?:其他|其餘|剩下))/gu, '\n')
    .split(/[\n;。]+/).map((line) => line.trim()).filter(Boolean);
  const facts = [];
  const issues = [];
  let excluded = new Set();
  for (const [index, source] of clauses.entries()) {
    try {
      if (/^(?:其他|其餘|剩下)(?:的)?(?:日期|日子|天)?(?:都|也)?(?:可以|可|有空|沒問題|行)$/.test(source.replace(/\s+/g, ''))) {
        if (!excluded.size) throw new Error('「其他」需要前面明確列出整天不行的日期。');
        for (const date of dates.filter((day) => !excluded.has(day))) {
          facts.push({ id: `${index}:${date}`, date, start: 0, end: 1440, status: 'available', certainty: 'explicit', source });
        }
        excluded = new Set();
        continue;
      }
      const parsed = readDates(source, dates);
      let body = parsed.body.replace(/[!！?？,，]+$/g, '').trim();
      const negative = body.match(/(?:都|也)?(?:不行|沒空|沒有空|没有空|不方便|不能參加|不能参加|無法參加|无法参加|有事|不能)$/);
      const positive = negative ? null : body.match(/(?:都|也)?(?:可以|可|有空|沒問題|行|能配合)$/);
      const intent = negative ? 'unavailable' : 'available';
      if (negative || positive) body = body.slice(0, -(negative ?? positive)[0].length).trim();
      const time = readTime(body, Boolean(negative || positive), dayparts);
      if (!time) throw new Error('時間或語意不明，請填明確起訖，或使用可校對的時段詞。');
      if (!body && positive && !positive[0].startsWith('都')) time.certainty = 'suggested';
      if (intent === 'unavailable' && time.start === 0 && time.end === 1440 && time.certainty === 'explicit') {
        excluded = new Set([...excluded, ...parsed.dates]);
      } else excluded = new Set();
      for (const date of parsed.dates) facts.push({ id: `${index}:${date}`, date, ...time, status: intent, source });
    } catch (error) {
      excluded = new Set();
      issues.push({ source, message: error.message });
    }
  }
  if (!clauses.length) issues.push({ source: '', message: '請填寫這位成員的空檔回覆。' });
  return { facts, issues };
}
