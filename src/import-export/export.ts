import Papa from 'papaparse';
import { DateTime } from 'luxon';
import type { CandidateSlot, MatchingWindow } from '../core/types';

export type ExportParticipant = { id: string; name: string };
export type ExportContext = {
  title: string;
  startDate: string;
  endDate: string;
  durationMinutes: number;
  timeZone: string;
  participants: ExportParticipant[];
  includeNames: boolean;
  slots: CandidateSlot[];
};

function dateLabel(value: number, timeZone: string): string {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('M/d (ccc)');
}

function timeLabel(value: number, timeZone: string): string {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('HH:mm');
}

export function buildPlainText(context: ExportContext): string {
  const lines = [
    context.title,
    `統計範圍：${context.startDate}–${context.endDate} · 候選時段長度：${context.durationMinutes} 分鐘`,
    '',
    context.slots.length ? '候選時段：' : '目前找不到符合指定長度的共同時段。'
  ];
  context.slots.slice(0, 10).forEach((slot, index) => {
    const people = `${slot.attendingIds.length}/${context.participants.length}`;
    const names = context.includeNames
      ? `（${slot.attendingIds.map((id) => context.participants.find((person) => person.id === id)?.name).filter(Boolean).join('、')}）`
      : '';
    lines.push(`${index + 1}. ${dateLabel(slot.start, context.timeZone)} ${timeLabel(slot.start, context.timeZone)}–${timeLabel(slot.end, context.timeZone)} · ${people}${names}`);
  });
  return lines.join('\n');
}

export function buildCsv(slots: CandidateSlot[], participants: ExportParticipant[], timeZone: string): string {
  return Papa.unparse(slots.map((slot) => ({
    date: DateTime.fromMillis(slot.start, { zone: timeZone }).toISODate(),
    start: DateTime.fromMillis(slot.start, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    end: DateTime.fromMillis(slot.end, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    attendees: slot.attendingIds.map((id) => participants.find((person) => person.id === id)?.name ?? id).join(', '),
    attendee_count: slot.attendingIds.length,
    possible_count: slot.possibleIds.length,
    unknown_count: slot.unknownIds.length,
    required_members_present: slot.requiredPresent
  })), { header: true });
}

export function buildMatchingWindowsText(windows: MatchingWindow[], durationMinutes: number, startDate: string, endDate: string, participants: ExportParticipant[], timeZone: string): string {
  const lines = [`有空嗎｜${startDate}～${endDate}｜活動時長 ${durationMinutes} 分鐘`, `全員共同空檔（${participants.length} 位成員）：`];
  for (const window of windows) {
    lines.push(`${dateLabel(window.start, timeZone)} ${timeLabel(window.start, timeZone)}–${timeLabel(window.end, timeZone)}；可開始 ${timeLabel(window.legalStartBounds.earliest, timeZone)}–${timeLabel(window.legalStartBounds.latest, timeZone)}`);
  }
  if (!windows.length) lines.push('目前沒有足夠長的全員共同空檔。');
  return lines.join('\n');
}

export function buildMatchingWindowsCsv(windows: MatchingWindow[], durationMinutes: number, participants: ExportParticipant[], timeZone: string): string {
  return Papa.unparse(windows.map((window) => ({
    date: DateTime.fromMillis(window.start, { zone: timeZone }).toISODate(),
    common_start: DateTime.fromMillis(window.start, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    common_end: DateTime.fromMillis(window.end, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    earliest_start: DateTime.fromMillis(window.legalStartBounds.earliest, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    latest_start: DateTime.fromMillis(window.legalStartBounds.latest, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm"),
    activity_duration_minutes: durationMinutes,
    participants: window.participantIds.map((id) => participants.find((person) => person.id === id)?.name ?? id).join(', '),
    participant_count: window.participantIds.length,
    all_required_participants_present: true
  })), { header: true });
}

function escapeIcs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

function icsUtc(epoch: number): string {
  return DateTime.fromMillis(epoch, { zone: 'UTC' }).toFormat("yyyyMMdd'T'HHmmss'Z'");
}

export function buildIcs(title: string, start: number, end: number, _timeZone: string, description = ''): string {
  const uid = `${crypto.randomUUID()}@youkongma.local`;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Youkongma//Availability Planner//ZH', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${icsUtc(Date.now())}`, `DTSTART:${icsUtc(start)}`, `DTEND:${icsUtc(end)}`,
    `SUMMARY:${escapeIcs(title)}`,
    ...(description ? [`DESCRIPTION:${escapeIcs(description)}`] : []),
    'END:VEVENT', 'END:VCALENDAR'
  ];
  return `${lines.join('\r\n')}\r\n`;
}
