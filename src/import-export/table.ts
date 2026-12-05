import Papa from 'papaparse';
import { DateTime } from 'luxon';
import type { ParseIssue } from '../core/types';

export type TableAvailabilityRow = {
  participantName: string;
  date: string;
  start: string;
  end: string;
  status: 'available' | 'unavailable' | 'possible';
  source: string;
};

export type TableImportResult = { rows: TableAvailabilityRow[]; issues: ParseIssue[] };

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_-]/g, '');
}

function statusValue(value: string): TableAvailabilityRow['status'] | undefined {
  const normalized = value.trim().toLowerCase();
  if (['available', 'free', '有空', '可以', '是'].includes(normalized)) return 'available';
  if (['unavailable', 'busy', '沒空', '没空', '不行', '否'].includes(normalized)) return 'unavailable';
  if (['possible', 'maybe', '可能', '待確認', '待确认'].includes(normalized)) return 'possible';
  return undefined;
}

export function parseAvailabilityTable(input: string): TableImportResult {
  const issues: ParseIssue[] = [];
  const parsed = Papa.parse<Record<string, string>>(input, { header: true, skipEmptyLines: 'greedy', delimiter: '' });
  const fields = parsed.meta.fields ?? [];
  const fieldMap = new Map(fields.map((field) => [normalizeHeader(field), field]));
  const pick = (...names: string[]) => names.map(normalizeHeader).map((name) => fieldMap.get(name)).find(Boolean);
  const participantField = pick('participant', 'name', '姓名', '成員', '成员', '發言者', '发言者');
  const dateField = pick('date', '日期', '活動日期', '活动日期');
  const startField = pick('start', '開始', '開始時間', '开始', '開始時段');
  const endField = pick('end', '結束', '結束時間', '结束', '結束時段');
  const statusField = pick('status', 'availability', '狀態', '状态', '空檔');
  if (!participantField || !dateField || !startField || !endField) {
    issues.push({ code: 'missing-columns', message: '表格至少需要姓名、日期、開始與結束欄位。', source: input.split('\n')[0] ?? '', severity: 'error' });
    return { rows: [], issues };
  }
  for (const error of parsed.errors) {
    issues.push({ code: 'table-format', message: error.message, source: String(error.row ?? ''), severity: 'review' });
  }

  const rows: TableAvailabilityRow[] = [];
  parsed.data.forEach((raw, index) => {
    const participantName = raw[participantField]?.trim() ?? '';
    const date = raw[dateField]?.trim() ?? '';
    const start = raw[startField]?.trim() ?? '';
    const end = raw[endField]?.trim() ?? '';
    const status = statusField ? statusValue(raw[statusField] ?? '') : 'available';
    const validDate = DateTime.fromISO(date, { zone: 'UTC' });
    const validTime = (value: string) => /^(?:[01]?\d|2[0-3]):[0-5]\d$|^24:00$/.test(value);
    if (!participantName || !validDate.isValid || validDate.toISODate() !== date || !validTime(start) || !validTime(end) || !status) {
      issues.push({ code: 'invalid-row', message: '這列的姓名、日期、時間或狀態無效，未匯入。', source: `row ${index + 2}: ${JSON.stringify(raw)}`, severity: 'error' });
      return;
    }
    const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const endMinute = end === '24:00' ? 1440 : Number(end.slice(0, 2)) * 60 + Number(end.slice(3));
    if (endMinute <= startMinute) {
      issues.push({ code: 'invalid-row', message: '結束時間必須晚於開始時間。', source: `row ${index + 2}: ${JSON.stringify(raw)}`, severity: 'error' });
      return;
    }
    rows.push({ participantName, date, start, end, status, source: JSON.stringify(raw) });
  });
  return { rows, issues };
}
