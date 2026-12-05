import type { EventRecord, ParticipantRecord, SourceMessageRecord } from './models';
import type { AvailabilityInterval, ParseIssue, SemanticFact } from './types';
import { parseChatTranscript } from './chat';
import { analyzeAvailability } from './parser';

export type IngestTranscriptResult = {
  participants: ParticipantRecord[];
  messages: SourceMessageRecord[];
  issues: ParseIssue[];
  facts: SemanticFact[];
};

export function ingestTranscript(event: EventRecord, input: string, referenceDate?: string): IngestTranscriptResult {
  const chat = parseChatTranscript(input, {
    timeZone: event.timeZone,
    yearHint: Number(event.startDate.slice(0, 4)),
    ...(referenceDate ? { referenceDate } : {})
  });
  const issues = [...chat.issues];
  const facts: SemanticFact[] = [];
  const participants = event.participants.map((person) => ({ ...person, availability: [...person.availability] }));
  const byParticipant = new Map<string, AvailabilityInterval[]>();
  const needsCorrectionReview = new Set<string>();

  const chatMessages = chat.messages.map((message, index) => {
    const name = message.participantName?.trim() || `未指定第 ${index + 1} 則`;
    let person = participants.find((candidate) => candidate.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
    if (!person) {
      person = { id: crypto.randomUUID(), name, required: false, availability: [] };
      participants.push(person);
    }

    const parsed = analyzeAvailability(message.text, {
      startDate: event.startDate,
      endDate: event.endDate,
      timeZone: event.timeZone,
      ...(message.referenceDate || referenceDate ? { referenceDate: message.referenceDate || referenceDate } : {}),
      dayWindow: event.dayWindow,
      allowCrossMidnight: event.allowCrossMidnight,
      confirmedLanguageConventions: ['taiwan-dot-hour'],
      participantId: person.id,
      participantName: name
    });
    facts.push(...parsed.facts);
    issues.push(...parsed.issues.map((issue) => ({ ...issue, source: `${name}：${issue.source}` })));
    if (parsed.issues.some((issue) => issue.code === 'correction-review')) needsCorrectionReview.add(person.id);
    const additions = byParticipant.get(person.id) ?? [];
    additions.push(...parsed.intervals.map((interval) => ({ ...interval, source: `reply:${person.id}:${message.text}` })));
    byParticipant.set(person.id, additions);

    return {
      id: crypto.randomUUID(), participantId: person.id, rawText: message.text, source: 'chat-transcript',
      ...(message.sentAt !== undefined ? { sentAt: message.sentAt } : {}),
      ...(message.referenceDate || referenceDate ? { referenceDate: message.referenceDate || referenceDate } : {}),
      issues: parsed.issues
    } satisfies SourceMessageRecord;
  });

  const previousChatSources = new Set(event.messages
    .filter((message) => message.source === 'chat-transcript' && message.participantId)
    .map((message) => `reply:${message.participantId}:${message.rawText}`));

  for (const person of participants) {
    const oldManual = person.availability.filter((interval) => ![...previousChatSources].some((source) => interval.source === source));
    let additions = byParticipant.get(person.id) ?? [];
    additions = additions.filter((interval, index, all) => all.findIndex((other) => other.start === interval.start && other.end === interval.end && other.status === interval.status && other.source === interval.source) === index);
    if (needsCorrectionReview.has(person.id)) {
      additions = additions.map((interval) => interval.status === 'available' ? { ...interval, status: 'possible', confirmed: false } : interval);
    } else {
      additions = markConflictsForReview(additions);
    }
    person.availability = [...oldManual, ...additions];
  }

  return {
    participants,
    messages: [...event.messages.filter((message) => message.source !== 'chat-transcript'), ...chatMessages],
    issues,
    facts
  };
}

function markConflictsForReview(intervals: AvailabilityInterval[]): AvailabilityInterval[] {
  const definite = intervals.filter((interval) => interval.confirmed && (interval.status === 'available' || interval.status === 'unavailable'));
  const output: AvailabilityInterval[] = [];
  for (const interval of intervals) {
    const conflicts = definite.filter((other) => other !== interval && other.status !== interval.status && other.start < interval.end && other.end > interval.start);
    if (!conflicts.length || !interval.confirmed || (interval.status !== 'available' && interval.status !== 'unavailable')) {
      output.push(interval);
      continue;
    }
    const boundaries = new Set([interval.start, interval.end]);
    for (const conflict of conflicts) {
      boundaries.add(Math.max(interval.start, conflict.start));
      boundaries.add(Math.min(interval.end, conflict.end));
    }
    const points = [...boundaries].sort((left, right) => left - right);
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index]!;
      const end = points[index + 1]!;
      if (end <= start) continue;
      const isConflicted = conflicts.some((conflict) => conflict.start <= start && conflict.end >= end);
      output.push(isConflicted
        ? { ...interval, start, end, status: 'possible', confirmed: false, source: `衝突待確認：${interval.source}` }
        : { ...interval, start, end });
    }
  }
  const deduped = new Map<string, AvailabilityInterval>();
  for (const interval of output) {
    const key = `${interval.start}:${interval.end}:${interval.status}:${interval.confirmed}`;
    const existing = deduped.get(key);
    if (existing && interval.status === 'possible') {
      deduped.set(key, { ...existing, source: `衝突待確認：${existing.source}` });
    } else if (!existing) deduped.set(key, interval);
  }
  return [...deduped.values()];
}
