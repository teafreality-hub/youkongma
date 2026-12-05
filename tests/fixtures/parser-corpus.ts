export type ParserFixture = {
  category: string;
  text: string;
  expectedDate: string;
  startMinute: number;
  endMinute: number;
};

const dateForms = [
  (m: number, d: number) => `2026/${m}/${d}`,
  (m: number, d: number) => `2026-${m}-${d}`,
  (m: number, d: number) => `${m}/${d}`,
  (m: number, d: number) => `${m}-${d}`,
  (m: number, d: number) => `${m}月${d}日`,
  (m: number, d: number) => `${m}月${d}號`,
  (m: number, d: number) => `${m}月${d}号`,
  (m: number, d: number) => `2026年${m}月${d}日`,
  (m: number, d: number) => `${m} / ${d}`,
  (m: number, d: number) => `2026 年 ${m} 月 ${d} 日`
];

const timeForms = [
  '14:00-15:00',
  '14:00～15:00',
  '下午2點到3點',
  '下午兩點到三點',
  '下午2時至3時',
  '14點到15點',
  '2pm-3pm',
  '下午2:00到下午3:00',
  '下午兩點-三點',
  '14:00 至 15:00'
];

const positiveForms = ['有空', '可以', '方便', '有時間', '可參加', '沒問題'];

export const parserCorpus: ParserFixture[] = dateForms.flatMap((dateForm, dateIndex) =>
  timeForms.flatMap((time, timeIndex) =>
    positiveForms.map((positive, positiveIndex) => {
      const day = 6;
      const month = 12;
      const punctuation = (dateIndex + timeIndex + positiveIndex) % 2 === 0 ? '，' : ' ';
      return {
        category: `明確日期時間-${dateIndex + 1}-${timeIndex + 1}-${positiveIndex + 1}`,
        text: `${dateForm(month, day)}${punctuation}${time}${punctuation}${positive}`,
        expectedDate: '2026-12-06',
        startMinute: 14 * 60,
        endMinute: 15 * 60
      };
    })
  )
);
