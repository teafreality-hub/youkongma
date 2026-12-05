import { DateTime } from 'luxon';
import type { ParseIssue } from './types';

export type TranscriptMessage = {
  participantName?: string;
  text: string;
  source: string;
  sentAt?: number;
  referenceDate?: string;
};

export type ChatParseResult = { messages: TranscriptMessage[]; issues: ParseIssue[] };
export type ChatParseOptions = { timeZone?: string; referenceDate?: string; yearHint?: number };

function parseDateHeader(line: string, yearHint?: number): string | undefined {
  const full = line.match(/^\s*(20\d{2})[/-](\d{1,2})[/-](\d{1,2})\s*$/);
  const monthDay = line.match(/^\s*(\d{1,2})[/-](\d{1,2})\s*$/);
  const chinese = line.match(/^\s*(20\d{2})年(\d{1,2})月(\d{1,2})日?\s*$/);
  const match = full ?? chinese;
  if (match) {
    const date = DateTime.fromObject({ year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }, { zone: 'UTC' });
    return date.isValid && date.toISODate() === `${match[1]}-${String(Number(match[2])).padStart(2, '0')}-${String(Number(match[3])).padStart(2, '0')}` ? date.toISODate()! : undefined;
  }
  if (monthDay && yearHint) {
    const date = DateTime.fromObject({ year: yearHint, month: Number(monthDay[1]), day: Number(monthDay[2]) }, { zone: 'UTC' });
    return date.isValid ? date.toISODate()! : undefined;
  }
  return undefined;
}

function splitSpeaker(value: string): { participantName?: string; text: string } {
  const colon = value.match(/^([^:：\n]{1,40})[:：]\s*(.*)$/);
  if (colon) return { participantName: colon[1]!.trim(), text: colon[2]!.trim() };
  const spaced = value.match(/^([^\s:：]{1,24})\s+(.+)$/);
  if (spaced) return { participantName: spaced[1]!.trim(), text: spaced[2]!.trim() };
  return { text: value.trim() };
}

export function parseChatTranscript(input: string, options: ChatParseOptions = {}): ChatParseResult {
  const messages: TranscriptMessage[] = [];
  const issues: ParseIssue[] = [];
  const lines = input.replace(/\r\n?/g, '\n').split('\n');
  const zone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
  const fallbackDate = options.referenceDate;
  const fallbackYear = fallbackDate ? DateTime.fromISO(fallbackDate, { zone: 'UTC' }).year : options.yearHint;
  let currentDate: string | undefined;

  for (const originalLine of lines) {
    const line = originalLine.trim();
    if (!line) continue;
    const dateHeader = parseDateHeader(line, fallbackYear);
    if (dateHeader) {
      currentDate = dateHeader;
      continue;
    }

    let messageDate = currentDate;
    let timeText = line;
    const timestamp = line.match(/^(?:(20\d{2}[/-]\d{1,2}[/-]\d{1,2})\s+)?(\d{1,2}:\d{2})(?:\s*([AP]M))?\s+(.+)$/i);
    if (timestamp) {
      if (timestamp[1]) messageDate = parseDateHeader(timestamp[1]);
      timeText = timestamp[4]!.trim();
    }

    const parts = splitSpeaker(timeText);
    if (!parts.participantName) {
      const previous = messages.at(-1);
      if (previous) {
        previous.text = `${previous.text}\n${line}`;
        previous.source = `${previous.source}\n${originalLine}`;
      } else {
        messages.push({ text: line, source: originalLine, ...(messageDate ? { referenceDate: messageDate } : {}) });
        issues.push({ code: 'speaker-review', message: '這行沒有可辨識的發言者，請指定成員。', source: originalLine, severity: 'review' });
      }
      continue;
    }

    const parsedMessage: TranscriptMessage = {
      participantName: parts.participantName,
      text: parts.text,
      source: originalLine,
      ...(messageDate ? { referenceDate: messageDate } : {})
    };
    const timeMatch = timestamp?.[2]?.match(/^(\d{1,2}):(\d{2})$/);
    if (messageDate && timeMatch) {
      const date = DateTime.fromISO(messageDate, { zone }).set({ hour: Number(timeMatch[1]), minute: Number(timeMatch[2]), second: 0, millisecond: 0 });
      if (date.isValid) parsedMessage.sentAt = date.toMillis();
      else issues.push({ code: 'message-time-review', message: '聊天訊息時間無效，請確認參考日期。', source: originalLine, severity: 'review' });
    }
    messages.push(parsedMessage);
  }

  if (!messages.length && input.trim()) {
    issues.push({ code: 'transcript-unrecognized', message: '找不到可辨識的訊息或發言者，請改用逐一輸入。', source: input, severity: 'review' });
  }
  return { messages, issues };
}
