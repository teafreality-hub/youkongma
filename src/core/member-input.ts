import { DateTime } from 'luxon';
import { parseParticipant, splitTranscript } from './member-grammar.mjs';
import { analyzeAvailability } from './parser';
import type { EventRecord } from './models';
import type { ParseContext, ParseResult, SemanticFact } from './types';

export type MemberInput = { id: string; name: string; text: string };

export function emptyMember(): MemberInput {
  return { id: crypto.randomUUID(), name: '', text: '' };
}

export function restoreMembers(event: EventRecord): MemberInput[] {
  return event.memberInputs ?? legacyMembers(event);
}

export function legacyMembers(event: EventRecord): MemberInput[] {
  const text = event.analysisInput ?? event.messages.filter((message) => message.source === 'chat-transcript').map((message) => {
    const name = event.participants.find((person) => person.id === message.participantId)?.name;
    return name ? `${name}：${message.rawText}` : message.rawText;
  }).join('\n');
  const { people, unassigned } = splitTranscript(text);
  const members = people.map((person, index) => ({
    id: event.participants.find((candidate) => candidate.name.toLocaleLowerCase() === person.name.toLocaleLowerCase())?.id ?? `legacy-member-${index}`,
    ...person
  }));
  if (unassigned.length) members.unshift({ id: 'legacy-unassigned', name: '', text: unassigned.join('\n') });
  return members.length ? members : [{ id: 'initial-member', name: '', text: '' }];
}

// Pending negative or unknown statements must not be counted as definite availability.
export function pendingMemberBlocks(event: EventRecord, participantId: string): ParseResult['intervals'] {
  return event.messages.filter((message) => message.participantId === participantId && message.source === 'chat-transcript')
    .flatMap((message) => {
      const unresolved = (message.facts ?? []).filter((fact) => fact.certainty === 'unresolved');
      const unknown = (message.issues?.length ?? 0) > 0 && (!unresolved.length || message.issues?.some((issue) => issue.code !== 'daypart-review'));
      const scopes = unknown ? [event.startDate] : [...new Set(unresolved.filter((fact) => fact.status !== 'available').flatMap((fact) => fact.dateScope))];
      return scopes.flatMap((date) => {
        const start = DateTime.fromISO(date, { zone: event.timeZone }).startOf('day');
        const end = unknown ? DateTime.fromISO(event.endDate, { zone: event.timeZone }).plus({ days: 1 }).startOf('day') : start.plus({ days: 1 }).startOf('day');
        return start.isValid && end.isValid && end > start ? [{
          start: start.toMillis(), end: end.toMillis(), status: 'possible' as const, confirmed: false, source: `待確認：${message.rawText}`
        }] : [];
      });
    });
}

// Keep a continuation beginning with「其他」with the dates it refers to.
export function memberClauses(text: string): string[] {
  const clauses: string[] = [];
  for (const line of text.split(/[\r\n;。]+/u).map((part) => part.trim()).filter(Boolean)) {
    if (/^(?:其他|其餘|剩下)/u.test(line) && clauses.length) clauses[clauses.length - 1] += ` ${line}`;
    else clauses.push(line);
  }
  return clauses;
}

function wallTime(date: string, minute: number, zone: string): number | undefined {
  const day = DateTime.fromISO(date, { zone });
  const value = minute === 1440 ? day.plus({ days: 1 }).startOf('day')
    : day.set({ hour: Math.floor(minute / 60), minute: minute % 60, second: 0, millisecond: 0 });
  if (!value.isValid || value.getPossibleOffsets().length !== 1) return undefined;
  if (minute !== 1440 && (value.toISODate() !== date || value.hour * 60 + value.minute !== minute)) return undefined;
  return value.toMillis();
}

export function analyzeMemberClause(text: string, context: ParseContext): ParseResult {
  const parsed = parseParticipant(text, context.startDate, context.endDate);
  // The existing parser also handles references, weekdays, clock words and corrections.
  if (parsed.issues.length) {
    const fallback = analyzeAvailability(text, context);
    const reviewable = new Set(['daypart-review', 'ambiguous-daypart-range', 'ambiguous-meridiem', 'possible-availability']);
    if (fallback.facts.some((fact) => fact.dateScope.length)
      && fallback.issues.every((issue) => reviewable.has(issue.code))) return fallback;
  }
  const issues: ParseResult['issues'] = parsed.issues.map((issue) => ({
    code: 'member-input-review', message: issue.message, source: issue.source, severity: 'review'
  }));
  const facts: SemanticFact[] = [];
  const intervals: ParseResult['intervals'] = [];
  for (const fact of parsed.facts) {
    const start = wallTime(fact.date, fact.start, context.timeZone);
    const end = wallTime(fact.date, fact.end, context.timeZone);
    if (start === undefined || end === undefined || end <= start) {
      issues.push({ code: 'invalid-local-time', message: '此日期的本地時間無效或重複，請修正時段。', source: fact.source, severity: 'review' });
      continue;
    }
    const suggested = fact.certainty === 'suggested';
    facts.push({
      ...(context.participantId ? { participantId: context.participantId } : {}),
      ...(context.participantName ? { participantName: context.participantName } : {}),
      source: fact.source, sourceSpan: { start: 0, end: text.length }, dateScope: [fact.date],
      status: fact.status, start, end, certainty: suggested ? 'unresolved' : 'explicit',
      unresolvedFields: suggested ? ['startTime', 'endTime'] : []
    });
    if (suggested) {
      if (!issues.some((issue) => issue.code === 'daypart-review')) {
        issues.push({ code: 'daypart-review', message: '請確認這個時段詞的實際起訖時間。', source: text, severity: 'review' });
      }
    } else intervals.push({ start, end, status: fact.status, confirmed: true, source: text });
  }
  return { facts, intervals, issues };
}
