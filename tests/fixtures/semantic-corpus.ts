export type CorpusInterval = {
  date: string;
  startMinute: number;
  endMinute: number;
  status: 'available' | 'unavailable' | 'possible';
  maxDurationMinutes?: number;
};

export type SemanticCorpusCase = {
  id: string;
  split: 'design-v1' | 'calibration-v1' | 'heldout-v2';
  category: string;
  text: string;
  expected: CorpusInterval[];
  requiresConfirmation: boolean;
};

const date = (day: number) => `2026-12-${String(day).padStart(2, '0')}`;
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const daypartClock = (minute: number) => {
  const hour = Math.floor(minute / 60);
  const displayHour = hour % 12 || 12;
  return `下午${displayHour}點${minute % 60 === 30 ? '半' : ''}`;
};
const positiveTerms = ['有空', '可以參加', '方便', '都可以', '能配合', '沒問題', '有時間', '可參加', 'OK', 'available'];
const negativeTerms = ['不行', '沒空', '不方便', '有事', '不能來', '無法出席', '沒辦法', '不能參加'];

function scenario(id: string, split: SemanticCorpusCase['split'], category: string, text: string, expected: CorpusInterval[] = [], requiresConfirmation = false): SemanticCorpusCase {
  return { id, split, category, text, expected, requiresConfirmation };
}

function interval(day: number, startMinute: number, endMinute: number, status: CorpusInterval['status'] = 'available', maxDurationMinutes?: number): CorpusInterval {
  return { date: date(day), startMinute, endMinute, status, ...(maxDurationMinutes === undefined ? {} : { maxDurationMinutes }) };
}

const design: SemanticCorpusCase[] = [];

// Each case changes the actual date/time/intent, not only punctuation.
for (let index = 0; index < 40; index += 1) {
  const day = 21 + (index % 11);
  const start = 13 * 60 + (index % 8) * 45;
  const duration = [60, 90, 120, 150, 180][index % 5]!;
  const end = start + duration;
  const term = positiveTerms[index % positiveTerms.length]!;
  const form = index % 4;
  const dayText = form === 3 ? `12月${day}日` : `12/${day}`;
  const timeText = form === 0 ? `${clock(start)}～${clock(end)}`
    : form === 1 ? `${clock(start)}-${clock(end)}`
      : form === 2 ? `${clock(start)}到${clock(end)}`
        : `${clock(start)}至${clock(end)}`;
  design.push(scenario(`D-POS-${String(index + 1).padStart(2, '0')}`, 'design-v1', 'explicit-positive', `成員${index + 1}：${dayText} ${timeText}${term}`, [interval(day, start, end)]));
}

for (let index = 0; index < 15; index += 1) {
  const day = 21 + ((index * 3) % 11);
  const start = (13 + (index % 5)) * 60 + (index % 2) * 30;
  const end = start + 60 + (index % 3) * 30;
  design.push(scenario(`D-NEG-${String(index + 1).padStart(2, '0')}`, 'design-v1', 'explicit-busy', `成員${index + 41}：12/${day} ${clock(start)}到${clock(end)}${negativeTerms[index % negativeTerms.length]}`, [interval(day, start, end, 'unavailable')]));
}

for (let index = 0; index < 10; index += 1) {
  const day = 21 + index;
  const start = 13 * 60 + (index % 4) * 30;
  const busyStart = start + 60;
  const busyEnd = busyStart + 60;
  const end = start + 240;
  design.push(scenario(`D-BUSY-GAP-${String(index + 1).padStart(2, '0')}`, 'design-v1', 'busy-subrange', `成員${index + 56}：12/${day} ${clock(start)}到${clock(end)}都可以，但${clock(busyStart)}到${clock(busyEnd)}有事`, [
    interval(day, start, busyStart), interval(day, busyStart, busyEnd, 'unavailable'), interval(day, busyEnd, end)
  ]));
}

for (let index = 0; index < 10; index += 1) {
  const firstDay = 21 + index;
  const secondDay = 21 + ((index + 5) % 11);
  const start = (13 + (index % 4)) * 60;
  const end = start + 120;
  design.push(scenario(`D-MONTH-LIST-${String(index + 1).padStart(2, '0')}`, 'design-v1', 'shared-month-date-list', `成員${index + 66}：12月以下日期${firstDay},${secondDay} ${clock(start)}到${clock(end)}都可以`, [interval(firstDay, start, end), interval(secondDay, start, end)]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  design.push(scenario(`D-FULL-DAY-${index + 1}`, 'design-v1', 'full-day', `成員${index + 76}：12/${day} 全天都可以`, [interval(day, 0, 1440)]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  design.push(scenario(`D-DOT-HOUR-${index + 1}`, 'design-v1', 'taiwan-dot-hour', `成員${index + 81}：12/${day} 1.後都可以`, [interval(day, 13 * 60, 23 * 60)]));
}

const weekdayNames = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];
const weekdayDates = [
  [21, 28], [22, 29], [23, 30], [24, 31], [25], [26], [27]
];
for (let index = 0; index < 5; index += 1) {
  const start = (13 + index) * 60;
  const end = start + 120;
  design.push(scenario(`D-WEEKDAY-${index + 1}`, 'design-v1', 'weekday-in-range', `成員${index + 86}：${weekdayNames[index]} ${clock(start)}到${clock(end)}可以`, weekdayDates[index]!.map((day) => interval(day, start, end))));
}

for (let index = 0; index < 5; index += 1) {
  const excluded = 21 + index;
  design.push(scenario(`D-EXCEPT-${index + 1}`, 'design-v1', 'date-exception', `成員${index + 91}：除了${excluded}號都可以`, [
    interval(excluded, 0, 1440, 'unavailable'),
    ...Array.from({ length: 11 }, (_, offset) => 21 + offset).filter((day) => day !== excluded).map((day) => interval(day, 540, 1380))
  ]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  design.push(scenario(`D-PERSONAL-LIMIT-${index + 1}`, 'design-v1', 'personal-duration-limit', `成員${index + 96}：12/${day} 13:00到18:00都可以，我最多只能待2小時`, [interval(day, 780, 1080, 'available', 120)]));
}

const calibration: SemanticCorpusCase[] = [];

for (let index = 0; index < 15; index += 1) {
  const day = 21 + ((index * 7) % 11);
  const start = 13 * 60 + (index % 9) * 30;
  const duration = [60, 90, 120, 150, 180][index % 5]!;
  const end = start + duration;
  const timeText = index % 2 === 0 ? `${daypartClock(start)}到${daypartClock(end)}` : `${clock(start)}至${clock(end)}`;
  const term = ['有空', '可以參加', '都可以', '方便', '沒問題'][index % 5]!;
  const dayText = index % 3 === 0 ? `12月${day}日` : `2026/12/${day}`;
  calibration.push(scenario(`C1-POS-${String(index + 1).padStart(2, '0')}`, 'calibration-v1', 'explicit-positive', `成員甲${index + 1}：${dayText} ${timeText}${term}`, [interval(day, start, end)]));
}

for (let index = 0; index < 8; index += 1) {
  const day = 21 + ((index * 4) % 11);
  const start = (14 + (index % 4)) * 60;
  const end = start + 90;
  const term = ['没空', '不行', '不方便', '不能参加'][index % 4]!;
  calibration.push(scenario(`C1-NEG-${String(index + 1).padStart(2, '0')}`, 'calibration-v1', 'simplified-busy', `成員乙${index + 1}：12月${day}日 ${clock(start)}到${clock(end)}${term}`, [interval(day, start, end, 'unavailable')]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  const firstStart = (13 + index) * 60;
  const firstEnd = firstStart + 60;
  const secondStart = firstEnd + 60;
  const secondEnd = secondStart + 60;
  calibration.push(scenario(`C1-MULTI-${index + 1}`, 'calibration-v1', 'multiple-intervals', `成員丙${index + 1}：12/${day} ${clock(firstStart)}到${clock(firstEnd)}可以，${clock(secondStart)}到${clock(secondEnd)}也有空`, [interval(day, firstStart, firstEnd), interval(day, secondStart, secondEnd)]));
}

for (let index = 0; index < 5; index += 1) {
  const firstDay = 21 + index;
  const secondDay = firstDay + 1;
  const start = 13 * 60 + index * 30;
  const end = start + 120;
  calibration.push(scenario(`C1-LIST-${index + 1}`, 'calibration-v1', 'bare-day-list', `成員丁${index + 1}：${firstDay}、${secondDay} ${clock(start)}到${clock(end)}都可以`, [interval(firstDay, start, end), interval(secondDay, start, end)]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 26 + index;
  calibration.push(scenario(`C1-FULL-${index + 1}`, 'calibration-v1', 'full-day', `成員戊${index + 1}：12/${day} 整天有空`, [interval(day, 0, 1440)]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  const end = 16 * 60 + index * 30;
  const limit = 90 + index * 15;
  calibration.push(scenario(`C1-LIMIT-${index + 1}`, 'calibration-v1', 'personal-limit', `成員己${index + 1}：12/${day} 13:00到${clock(end)}可以，我只能待${limit}分鐘`, [interval(day, 780, end, 'available', limit)]));
}

const ambiguousTexts = [
  (day: number) => `成員庚：12/${day} 下午到晚上都可以`,
  (day: number) => `成員辛：12/${day} 7-9點可以`,
  (day: number) => `成員壬：12/${day} 有空`,
  (_day: number) => '成員癸：明天晚上有空',
  (day: number) => `成員甲：12/${day} 看情況`,
  (day: number) => `成員乙：12/${day} 13:00到15:00可能有空`,
  (_day: number) => '成員丙：我跟阿明一樣'
];
for (let index = 0; index < ambiguousTexts.length; index += 1) {
  const day = 21 + index;
  const expected = index === 5 ? [interval(day, 13 * 60, 15 * 60, 'possible')] : [];
  calibration.push(scenario(`C1-REVIEW-${index + 1}`, 'calibration-v1', 'requires-confirmation', ambiguousTexts[index]!(day), expected, true));
}

const heldoutV2: SemanticCorpusCase[] = [];
const chineseClock = (minute: number) => {
  const hour = Math.floor(minute / 60);
  return `下午${hour % 12 || 12}點${minute % 60 === 30 ? '半' : ''}`;
};

for (let index = 0; index < 15; index += 1) {
  const day = 21 + ((index * 4) % 11);
  const start = 13 * 60 + 30 + (index % 5) * 60;
  const duration = [60, 90, 120, 150, 180][index % 5]!;
  const end = start + duration;
  const dayText = index % 2 === 0 ? `12月${day}日` : `2026/12/${day}`;
  heldoutV2.push(scenario(`H2-POS-${String(index + 1).padStart(2, '0')}`, 'heldout-v2', 'explicit-Chinese-clock', `新成員${index + 1}：${dayText} ${chineseClock(start)}到${chineseClock(end)}都可以`, [interval(day, start, end)]));
}

for (let index = 0; index < 10; index += 1) {
  const day = 21 + ((index * 3) % 11);
  const start = (16 + (index % 4)) * 60 + (index % 2) * 30;
  const end = start + 60 + (index % 3) * 30;
  const term = ['沒空', '不行', '不方便', '不能參加', '不能参加', '無法出席', '无法出席', '有事', '沒辦法', '没办法'][index]!;
  heldoutV2.push(scenario(`H2-NEG-${String(index + 1).padStart(2, '0')}`, 'heldout-v2', 'negative-meaning', `新成員乙${index + 1}：2026/12/${day} ${clock(start)}至${clock(end)}${term}`, [interval(day, start, end, 'unavailable')]));
}

for (let index = 0; index < 5; index += 1) {
  const firstDay = 21 + index;
  const secondDay = firstDay + 1;
  const firstStart = 13 * 60 + index * 30;
  const firstEnd = firstStart + 120;
  const secondStart = 18 * 60;
  const secondEnd = secondStart + 90;
  heldoutV2.push(scenario(`H2-CLAUSES-${index + 1}`, 'heldout-v2', 'date-scoped-clauses', `新成員丙${index + 1}：12/${firstDay} ${clock(firstStart)}到${clock(firstEnd)}有空，12/${secondDay} ${clock(secondStart)}到${clock(secondEnd)}不方便`, [
    interval(firstDay, firstStart, firstEnd), interval(secondDay, secondStart, secondEnd, 'unavailable')
  ]));
}

for (let index = 0; index < 5; index += 1) {
  const excluded = 22 + index;
  heldoutV2.push(scenario(`H2-EXCEPT-${index + 1}`, 'heldout-v2', 'explicit-date-exception', `新成員丁${index + 1}：除了${excluded}號之外，其餘日期都可以`, [
    interval(excluded, 0, 1440, 'unavailable'),
    ...Array.from({ length: 11 }, (_, offset) => 21 + offset).filter((day) => day !== excluded).map((day) => interval(day, 540, 1380))
  ]));
}

for (let index = 0; index < 5; index += 1) {
  const day = 21 + index;
  heldoutV2.push(scenario(`H2-CORRECTION-${index + 1}`, 'heldout-v2', 'clear-same-person-correction', `新成員戊${index + 1}：12/${day} 下午2點到5點有空\n新成員戊${index + 1}：喔不對，下午3點到4點才行`, [interval(day, 15 * 60, 16 * 60)]));
}

for (let index = 0; index < 5; index += 1) {
  const firstDay = 21 + index;
  const secondDay = firstDay + 5;
  const start = 14 * 60 + (index % 3) * 30;
  const end = start + 90;
  heldoutV2.push(scenario(`H2-MONTH-LIST-${index + 1}`, 'heldout-v2', 'shared-month-list', `新成員己${index + 1}：12月以下日期${firstDay}、${secondDay} ${clock(start)}到${clock(end)}皆可`, [interval(firstDay, start, end), interval(secondDay, start, end)]));
}

const heldoutReviewTexts = [
  (day: number) => `保留甲：12/${day} 下午到晚上都可以`,
  (day: number) => `保留乙：12/${day} 7-9點可以`,
  (day: number) => `保留丙：12/${day} 我有空`,
  (day: number) => `保留丁：12/${day} 13:00到15:00可能有空`,
  (_day: number) => '保留戊：我跟阿明一樣'
];
for (let index = 0; index < heldoutReviewTexts.length; index += 1) {
  const day = 26 + index;
  const expected = index === 3 ? [interval(day, 13 * 60, 15 * 60, 'possible')] : [];
  heldoutV2.push(scenario(`H2-REVIEW-${index + 1}`, 'heldout-v2', 'uncertain-or-incomplete', heldoutReviewTexts[index]!(day), expected, true));
}

export const semanticCorpus: SemanticCorpusCase[] = [...design, ...calibration, ...heldoutV2];
