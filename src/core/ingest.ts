import { DateTime } from 'luxon';
import type { EventRecord, ParticipantRecord, SourceMessageRecord } from './models';
import type { AvailabilityInterval, ParseIssue, SemanticFact, UnresolvedQuestion } from './types';
import { parseChatTranscript, type ChatParseResult } from './chat';
import { analyzeAvailability } from './parser';
import { analyzeMemberClause, memberClauses, type MemberInput } from './member-input';

export type IngestTranscriptResult = {
  participants: ParticipantRecord[];
  messages: SourceMessageRecord[];
  issues: ParseIssue[];
  facts: SemanticFact[];
  unresolvedQuestions: UnresolvedQuestion[];
};

export function ingestTranscript(event: EventRecord, input: string, referenceDate?: string): IngestTranscriptResult {
  const chat = parseChatTranscript(input, {
    timeZone: event.timeZone,
    yearHint: Number(event.startDate.slice(0, 4)),
    ...(referenceDate ? { referenceDate } : {})
  });
  return ingestMessages(event, chat, referenceDate, false);
}

export function ingestMemberReplies(event: EventRecord, members: MemberInput[], referenceDate?: string): IngestTranscriptResult {
  const participants = members.map(({ id, name }) => ({ id, name: name.trim(), required: true, availability: [] }));
  const chat: ChatParseResult = {
    messages: members.flatMap((member) => memberClauses(member.text).map((text) => ({
      participantName: member.name.trim(), text, source: text
    }))),
    issues: []
  };
  return ingestMessages({ ...event, participants, messages: [] }, chat, referenceDate, true);
}

function ingestMessages(event: EventRecord, chat: ChatParseResult, referenceDate: string | undefined, memberMode: boolean): IngestTranscriptResult {
  const issues = [...chat.issues];
  const facts: SemanticFact[] = [];
  const unresolvedQuestions: UnresolvedQuestion[] = [];
  const participants = event.participants.map((person) => ({ ...person, availability: [...person.availability] }));
  const byParticipant = new Map<string, AvailabilityInterval[]>();

  const latestReply = new Map<string, { source: string; date?: string }>();
  const chatMessages = chat.messages.map((message, index) => {
    const name = message.participantName?.trim() || `未指定第 ${index + 1} 則`;
    let person = participants.find((candidate) => candidate.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
    if (!person) {
      person = { id: crypto.randomUUID(), name, required: false, availability: [] };
      participants.push(person);
    }

    const priorReply = latestReply.get(person.id);
    const isCorrection = /喔不對|哦不对|更正|不對|不对|改成|我改/u.test(message.text);
    const effectiveText = isCorrection && priorReply?.date && !/(?:20\d{2}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}|\d{1,2}月\d{1,2})/u.test(message.text)
      ? `${priorReply.date} ${message.text}`
      : message.text;
    const parsed = (memberMode ? analyzeMemberClause : analyzeAvailability)(effectiveText, {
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
    const sourceMessageId = crypto.randomUUID();
    const messageFacts = parsed.facts.map((fact) => ({ ...fact, source: message.text, sourceMessageId }));
    facts.push(...messageFacts);
    issues.push(...parsed.issues.map((issue) => ({ ...issue, source: `${name}：${issue.source}` })));
    if (parsed.issues.length) {
      const unresolvedFacts = messageFacts.filter((fact) => fact.certainty === 'unresolved');
      const fields = [...new Set(unresolvedFacts.flatMap((fact) => fact.unresolvedFields))];
      unresolvedQuestions.push({
        sourceMessageId,
        participantId: person.id,
        participantName: name,
        sourceText: message.text,
        code: parsed.issues[0]!.code,
        message: [...new Set(parsed.issues.map((issue) => issue.message))].join('；'),
        dateScope: [...new Set(unresolvedFacts.flatMap((fact) => fact.dateScope))],
        ...(unresolvedFacts.find((fact) => fact.start !== undefined)?.start !== undefined ? { start: unresolvedFacts.find((fact) => fact.start !== undefined)!.start } : {}),
        ...(unresolvedFacts.find((fact) => fact.end !== undefined)?.end !== undefined ? { end: unresolvedFacts.find((fact) => fact.end !== undefined)!.end } : {}),
        ...(unresolvedFacts.find((fact) => fact.status !== 'possible')?.status === 'available' ? { status: 'available' as const }
          : unresolvedFacts.find((fact) => fact.status !== 'possible')?.status === 'unavailable' ? { status: 'unavailable' as const } : {}),
        unresolvedFields: fields.length ? fields : ['availability']
      });
    }
    let additions = byParticipant.get(person.id) ?? [];
    const sourceKey = `reply:${person.id}:${message.text}`;
    if (isCorrection && parsed.intervals.length && !parsed.issues.some((issue) => issue.code === 'correction-review') && priorReply) {
      additions = additions.filter((interval) => interval.source !== priorReply.source);
    }
    additions.push(...parsed.intervals.map((interval) => {
      const limit = parsed.facts.find((fact) => fact.start === interval.start && fact.end === interval.end)?.maxDurationMinutes;
      return { ...interval, source: sourceKey, ...(limit === undefined ? {} : { maxDurationMinutes: limit }) };
    }));
    byParticipant.set(person.id, additions);
    const parsedDates = [...new Set(messageFacts.flatMap((fact) => fact.dateScope))];
    if (parsed.intervals.length || parsedDates.length) latestReply.set(person.id, { source: sourceKey, ...(parsedDates.length === 1 ? { date: parsedDates[0] } : {}) });

    return {
      id: sourceMessageId, participantId: person.id, rawText: message.text, source: 'chat-transcript',
      ...(message.sentAt !== undefined ? { sentAt: message.sentAt } : {}),
      ...(message.referenceDate || referenceDate ? { referenceDate: message.referenceDate || referenceDate } : {}),
      issues: parsed.issues,
      facts: messageFacts
    } satisfies SourceMessageRecord;
  });

  const previousChatSources = new Set(event.messages
    .filter((message) => message.source === 'chat-transcript' && message.participantId)
    .map((message) => `reply:${message.participantId}:${message.rawText}`));

  for (const person of participants) {
    const oldManual = person.availability.filter((interval) => ![...previousChatSources].some((source) => interval.source === source));
    let additions = byParticipant.get(person.id) ?? [];
    additions = additions.filter((interval, index, all) => all.findIndex((other) => other.start === interval.start && other.end === interval.end && other.status === interval.status && other.source === interval.source) === index);
    additions = markConflictsForReview(additions);
    for (const interval of additions.filter((entry) => entry.status === 'possible' && entry.source.startsWith(`衝突待確認：reply:${person.id}:`))) {
      const sourceText = interval.source.slice(`衝突待確認：reply:${person.id}:`.length);
      const sourceMessage = chatMessages.find((message) => message.participantId === person.id && message.rawText === sourceText);
      if (!sourceMessage) continue;
      unresolvedQuestions.push({
        sourceMessageId: sourceMessage.id,
        participantId: person.id,
        participantName: person.name,
        sourceText,
        code: 'conflicting-intent',
        message: '同一時段有互相衝突的回覆，請確認最後有效內容。',
        dateScope: [DateTime.fromMillis(interval.start, { zone: event.timeZone }).toISODate()!],
        start: interval.start,
        end: interval.end,
        unresolvedFields: ['availability']
      });
    }
    person.availability = [...oldManual, ...additions];
  }

  return {
    participants,
    messages: [...event.messages.filter((message) => message.source !== 'chat-transcript'), ...chatMessages],
    issues,
    facts,
    unresolvedQuestions: [...new Map(unresolvedQuestions.map((question) => [
      `${question.participantId}:${question.sourceMessageId}:${question.code}:${question.start ?? ''}:${question.end ?? ''}`,
      question
    ])).values()]
  };
}

function markConflictsForReview(intervals: AvailabilityInterval[]): AvailabilityInterval[] {
  const output: AvailabilityInterval[] = [];
  for (const interval of intervals) {
    if (!interval.confirmed || (interval.status !== 'available' && interval.status !== 'unavailable')) {
      output.push(interval);
      continue;
    }
    const overlapping = intervals.filter((other) => other !== interval && other.start < interval.end && other.end > interval.start);
    const sameMessageBusyOverride = interval.status === 'available'
      ? overlapping.filter((other) => other.status === 'unavailable' && other.source === interval.source)
      : [];
    const uncertainOverlap = overlapping.filter((other) => {
      if (other.status === 'possible') return true;
      const opposite = (interval.status === 'available' && other.status === 'unavailable')
        || (interval.status === 'unavailable' && other.status === 'available');
      return opposite && other.source !== interval.source;
    });
    if (!sameMessageBusyOverride.length && !uncertainOverlap.length) {
      output.push(interval);
      continue;
    }
    const boundaries = new Set([interval.start, interval.end]);
    for (const conflict of [...sameMessageBusyOverride, ...uncertainOverlap]) {
      boundaries.add(Math.max(interval.start, conflict.start));
      boundaries.add(Math.min(interval.end, conflict.end));
    }
    const points = [...boundaries].sort((left, right) => left - right);
    for (let index = 0; index < points.length - 1; index += 1) {
      const start = points[index]!;
      const end = points[index + 1]!;
      if (end <= start) continue;
      if (sameMessageBusyOverride.some((conflict) => conflict.start <= start && conflict.end >= end)) continue;
      const isUncertain = uncertainOverlap.some((conflict) => conflict.start <= start && conflict.end >= end);
      const cleanSource = interval.source.replace(/^衝突待確認：/u, '');
      output.push(isUncertain
        ? { ...interval, start, end, status: 'possible', confirmed: false, source: `衝突待確認：${cleanSource}` }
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
