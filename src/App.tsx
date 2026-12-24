import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Check, ClipboardCopy, Download, FileUp, Plus, Trash2 } from 'lucide-react';
import { DateTime } from 'luxon';
import type { MatchingWindow, ParseIssue, ParticipantSchedule, SemanticFact, UnresolvedQuestion } from './core/types';
import { ingestMemberReplies, type IngestTranscriptResult } from './core/ingest';
import { emptyMember, legacyMembers, pendingMemberBlocks, restoreMembers, type MemberInput } from './core/member-input';
import { splitTranscript } from './core/member-grammar.mjs';
import { EventSchema, type EventRecord, type ParticipantRecord, type SourceMessageRecord } from './core/models';
import { findMatchingWindows } from './core/common-availability';
import { buildDailySearchWindows } from './core/daily-search-windows';
import { createBackup, parseBackup } from './storage/backup';
import { clearAllEvents, deleteEvent, listEvents, saveEvent } from './storage/db';
import { parseAvailabilityTable } from './import-export/table';
import { buildIcs, buildMatchingWindowsCsv, buildMatchingWindowsText } from './import-export/export';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';

function newEvent(): EventRecord {
  const today = DateTime.now().setZone(zone).toISODate() ?? '2026-01-01';
  return {
    id: crypto.randomUUID(), title: '有空嗎', startDate: today,
    endDate: DateTime.fromISO(today, { zone: 'UTC' }).plus({ days: 7 }).toISODate()!,
    timeZone: zone, durationMinutes: 120, stepMinutes: 15,
    dayWindow: { startMinute: 0, endMinute: 1440 }, allowCrossMidnight: false,
    requiredParticipantIds: [], participants: [], messages: [], createdAt: Date.now(), updatedAt: Date.now()
  };
}

function saveFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function timeLabel(value: number, timeZone: string) {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('HH:mm');
}

function dateTimeLabel(value: number, timeZone: string) {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('M/d (ccc)');
}

function dateTimeInputValue(value: number, timeZone: string) {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat("yyyy-MM-dd'T'HH:mm");
}

function parseDateTimeInput(value: string, timeZone: string): number | undefined {
  const parsed = DateTime.fromISO(value, { zone: timeZone, setZone: true });
  if (!parsed.isValid || parsed.getPossibleOffsets().length !== 1 || parsed.toFormat("yyyy-MM-dd'T'HH:mm") !== value) return undefined;
  return parsed.toMillis();
}

function matchingWindowId(window: MatchingWindow): string {
  return `${window.start}-${window.end}`;
}

function semanticContextKey(event: EventRecord, referenceDate = '') {
  return JSON.stringify([event.startDate, event.endDate, event.timeZone, event.dayWindow.startMinute, event.dayWindow.endMinute, event.allowCrossMidnight, referenceDate]);
}

function analysisKey(contextKey: string, transcript: string) {
  return JSON.stringify([contextKey, transcript]);
}

function savedAnalysisKey(event: EventRecord) {
  return event.analysisContextKey && event.analysisInput !== undefined
    ? analysisKey(event.analysisContextKey, event.analysisInputMode === 'members' ? event.analysisInput : JSON.stringify(legacyMembers(event)))
    : '';
}

function retainConfirmedSources(result: IngestTranscriptResult, previous: EventRecord, contextMatches: boolean): IngestTranscriptResult {
  if (!contextMatches) return result;
  const priorBySource = new Map<string, NonNullable<SourceMessageRecord['facts']>>();
  for (const message of previous.messages) {
    if (message.source !== 'chat-transcript' || !message.participantId) continue;
    const person = previous.participants.find((item) => item.id === message.participantId);
    const confirmed = (message.facts ?? []).filter((fact) => fact.certainty === 'confirmed');
    if (person && confirmed.length) priorBySource.set(JSON.stringify([person.name, message.rawText]), confirmed);
  }
  const participants = result.participants.map((person) => ({ ...person, availability: [...person.availability] }));
  const resolvedIssues = new Set<string>();
  const messages = result.messages.map((message) => {
    if (message.source !== 'chat-transcript' || !message.participantId) return message;
    const person = participants.find((item) => item.id === message.participantId);
    const saved = person ? priorBySource.get(JSON.stringify([person.name, message.rawText])) : undefined;
    const unresolved = (message.issues?.length ?? 0) > 0 || (message.facts ?? []).some((fact) => fact.certainty === 'unresolved');
    if (!person || !saved?.length || !unresolved) return message;
    const revived = saved.map((fact) => ({ ...fact, participantId: person.id, participantName: person.name, sourceMessageId: message.id }));
    const known = (message.facts ?? []).filter((fact) => fact.certainty !== 'unresolved');
    const allFacts = [...known, ...revived].filter((fact, index, all) => all.findIndex((other) =>
      other.status === fact.status && other.certainty === fact.certainty && other.start === fact.start && other.end === fact.end && other.dateScope.join(',') === fact.dateScope.join(',')
    ) === index);
    const sourceKey = `reply:${person.id}:${message.rawText}`;
    const revivedIntervals = revived.flatMap((fact) => fact.start === undefined || fact.end === undefined ? [] : [{
      start: fact.start, end: fact.end, status: fact.status, confirmed: true, source: sourceKey,
      ...(fact.maxDurationMinutes === undefined ? {} : { maxDurationMinutes: fact.maxDurationMinutes })
    }]);
    person.availability = [
      ...person.availability.filter((interval) => !(interval.source === sourceKey && interval.status === 'possible' && !interval.confirmed)),
      ...revivedIntervals.filter((interval) => !person.availability.some((existing) => existing.start === interval.start && existing.end === interval.end && existing.status === interval.status && existing.confirmed))
    ];
    resolvedIssues.add(`${person.name}：${message.rawText}`);
    return { ...message, issues: [], facts: allFacts };
  });
  const issues = result.issues.filter((issue) => ![...resolvedIssues].some((source) => issue.source === source || issue.source.startsWith(source)));
  return { ...result, participants, messages, issues, unresolvedQuestions: buildQuestions(messages, participants) };
}

function durationFromInputs(hours: string, minutes: string): number | undefined {
  if (!/^\d+$/.test(hours) || !/^\d+$/.test(minutes)) return undefined;
  const hourValue = Number(hours);
  const minuteValue = Number(minutes);
  const total = hourValue * 60 + minuteValue;
  return hourValue <= 24 && minuteValue <= 59 && total >= 5 && total <= 1440 ? total : undefined;
}

function buildQuestions(messages: SourceMessageRecord[], participants: ParticipantRecord[]): UnresolvedQuestion[] {
  return messages.flatMap((message) => {
    const issues = message.issues ?? [];
    const unresolvedFacts = (message.facts ?? []).filter((fact) => fact.certainty === 'unresolved');
    if (!issues.length && !unresolvedFacts.length) return [];
    const participant = participants.find((person) => person.id === message.participantId);
    const fields = [...new Set(unresolvedFacts.flatMap((fact) => fact.unresolvedFields))];
    const firstStart = unresolvedFacts.find((fact) => fact.start !== undefined)?.start;
    const firstEnd = unresolvedFacts.find((fact) => fact.end !== undefined)?.end;
    return [{
      sourceMessageId: message.id,
      participantId: message.participantId ?? '',
      participantName: participant?.name ?? '未指定成員',
      sourceText: message.rawText,
      code: issues[0]?.code ?? 'unresolved',
      message: [...new Set(issues.map((issue) => issue.message))].join('；') || '這則回覆仍有內容待確認。',
      dateScope: [...new Set(unresolvedFacts.flatMap((fact) => fact.dateScope))],
      ...(firstStart === undefined ? {} : { start: firstStart }),
      ...(firstEnd === undefined ? {} : { end: firstEnd }),
      ...(unresolvedFacts.find((fact) => fact.status !== 'possible')?.status === 'available' ? { status: 'available' as const }
        : unresolvedFacts.find((fact) => fact.status !== 'possible')?.status === 'unavailable' ? { status: 'unavailable' as const } : {}),
      unresolvedFields: fields.length ? fields : ['availability']
    }];
  });
}

function App() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [event, setEvent] = useState<EventRecord | null>(null);
  const [transcript, setTranscript] = useState('');
  const [members, setMembers] = useState<MemberInput[]>([]);
  const [referenceDate, setReferenceDate] = useState('');
  const [durationHours, setDurationHours] = useState('2');
  const [durationMinutes, setDurationMinutes] = useState('0');
  const [setupConfirmed, setSetupConfirmed] = useState(false);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [analysisSnapshot, setAnalysisSnapshot] = useState('');
  const [questions, setQuestions] = useState<UnresolvedQuestion[]>([]);
  const [questionTimes, setQuestionTimes] = useState<Record<string, { start: string; end: string }>>({});
  const [calendarWindowId, setCalendarWindowId] = useState('');
  const [calendarStartTimes, setCalendarStartTimes] = useState<Record<string, string>>({});
  const [reviewIssues, setReviewIssues] = useState<ParseIssue[]>([]);
  const [notice, setNotice] = useState('資料只儲存在這部裝置的瀏覽器中。');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [hasCleared, setHasCleared] = useState(false);

  useEffect(() => {
    void (async () => {
      let found = await listEvents();
      if (!found.length) {
        const initial = newEvent();
        await saveEvent(initial);
        found = [initial];
      }
      const current = found[0]!;
      setEvents(found);
      setEvent(current);
      setDurationHours(String(Math.floor(current.durationMinutes / 60)));
      setDurationMinutes(String(current.durationMinutes % 60));
      setMembers(restoreMembers(current));
      const restoredReferenceDate = current.analysisReferenceDate ?? '';
      setReferenceDate(restoredReferenceDate);
      setQuestions(buildQuestions(current.messages, current.participants));
      const analyzed = current.messages.some((message) => message.source === 'chat-transcript');
      setHasAnalyzed(analyzed);
      setSetupConfirmed(analyzed && current.analysisContextKey === semanticContextKey(current, restoredReferenceDate));
      setAnalysisSnapshot(savedAnalysisKey(current));
    })();
  }, []);

  useEffect(() => {
    if (!event) return;
    let active = true;
    try {
      const next = EventSchema.parse({ ...event, updatedAt: Date.now() });
      setNotice('正在儲存至這部裝置…');
      void saveEvent(next).then(async () => {
        if (!active) return;
        setNotice('已儲存在這部裝置。');
        setEvents(await listEvents());
      }).catch(() => { if (active) setNotice('無法儲存至本機，請先下載備份。'); });
    } catch {
      setNotice('設定無效，請檢查日期、時長或時區。');
    }
    return () => { active = false; };
  }, [event]);

  const totalDuration = durationFromInputs(durationHours, durationMinutes);
  const rangeValid = Boolean(event && event.startDate && event.endDate && event.endDate >= event.startDate
    && DateTime.fromISO(event.startDate, { zone: 'UTC' }).isValid && DateTime.fromISO(event.endDate, { zone: 'UTC' }).isValid
    && DateTime.fromISO(event.endDate, { zone: 'UTC' }).diff(DateTime.fromISO(event.startDate, { zone: 'UTC' }), 'days').days < 366);
  const stale = Boolean(event && hasAnalyzed && (!setupConfirmed || analysisSnapshot !== analysisKey(semanticContextKey(event, referenceDate), JSON.stringify(members))));
  const matchingWindows = useMemo(() => {
    const current = event;
    if (!current || !hasAnalyzed || stale || !totalDuration || !rangeValid) return [];
    const participants = current.participants.map((person): ParticipantSchedule => ({
      id: person.id,
      name: person.name,
      required: current.requiredParticipantIds.includes(person.id),
      ...(person.maxDurationMinutes === undefined ? {} : { maxDurationMinutes: person.maxDurationMinutes }),
      availability: [...person.availability, ...(current.analysisInputMode === 'members' ? pendingMemberBlocks(current, person.id) : [])].map((interval) => ({
        start: interval.start, end: interval.end, status: interval.status, confirmed: interval.confirmed,
        source: interval.source,
        ...(interval.preference === undefined ? {} : { preference: interval.preference }),
        ...(interval.maxDurationMinutes === undefined ? {} : { maxDurationMinutes: interval.maxDurationMinutes })
      }))
    }));
    const windows: MatchingWindow[] = [];
    for (const window of buildDailySearchWindows(current, current.dayWindow)) {
      windows.push(...findMatchingWindows(participants, {
        window, durationMs: totalDuration * 60_000,
        requiredParticipantIds: current.requiredParticipantIds
      }));
    }
    return windows;
  }, [event, hasAnalyzed, stale, totalDuration, rangeValid]);

  if (!event && hasCleared) return <main className="page-shell cleared-page"><section className="panel"><p className="eyebrow">本機資料</p><h1>統計資料已清除</h1><p className="muted">這部裝置上的統計內容、貼上文字和校對結果都已移除。</p><button className="button primary" onClick={async () => { const created = newEvent(); await saveEvent(created); setEvents([created]); setEvent(created); setHasCleared(false); setSetupConfirmed(false); setHasAnalyzed(false); setTranscript(''); setMembers(restoreMembers(created)); }}><Plus size={17} />開始新統計</button></section></main>;
  if (!event) return <main className="loading">正在開啟空檔統計…</main>;

  const currentEvent = event;
  const memberNames = members.map((member) => member.name.trim().toLocaleLowerCase());
  const validMembers = members.length > 0 && members.every((member) => member.name.trim() && member.text.trim())
    && new Set(memberNames).size === members.length;
  const validForAnalysis = setupConfirmed && rangeValid && totalDuration !== undefined && validMembers;
  const selectedCalendarWindowId = matchingWindows.some((window) => matchingWindowId(window) === calendarWindowId)
    ? calendarWindowId
    : matchingWindows[0] ? matchingWindowId(matchingWindows[0]) : '';
  const selectedCalendarWindow = matchingWindows.find((window) => matchingWindowId(window) === selectedCalendarWindowId);
  const selectedCalendarStartText = selectedCalendarWindow
    ? calendarStartTimes[selectedCalendarWindowId] ?? dateTimeInputValue(selectedCalendarWindow.legalStartBounds.earliest, currentEvent.timeZone)
    : '';
  const selectedCalendarStart = parseDateTimeInput(selectedCalendarStartText, currentEvent.timeZone);
  const selectedCalendarStartIsValid = Boolean(selectedCalendarWindow && selectedCalendarStart !== undefined
    && selectedCalendarStart >= selectedCalendarWindow.legalStartBounds.earliest
    && selectedCalendarStart <= selectedCalendarWindow.legalStartBounds.latest);

  const updateEvent = (partial: Partial<EventRecord>) => setEvent((current) => current ? { ...current, ...partial, updatedAt: Date.now() } : current);

  function updateMembers(next: MemberInput[]) {
    setMembers(next);
    updateEvent({ memberInputs: next });
  }

  function importTranscript() {
    const parsed = splitTranscript(transcript);
    if (!parsed.people.length || parsed.unassigned.length) {
      setNotice('請在每位成員回覆前加上「姓名：」，並確認沒有未指定成員的文字。');
      return;
    }
    if (parsed.rangeHints.length) {
      const monthDay = (date: string) => DateTime.fromISO(date, { zone: 'UTC' }).toFormat('M/d');
      const normalizeHint = (hint: string) => hint.split('/').map(Number).join('/');
      if (parsed.rangeHints.some((hints) => normalizeHint(hints[0]!) !== monthDay(currentEvent.startDate)
        || normalizeHint(hints[1]!) !== monthDay(currentEvent.endDate))) {
        setNotice('貼文的統計範圍與上方日期不同，請先調整日期。');
        return;
      }
    }
    const next = members.filter((member) => member.name.trim() || member.text.trim()).map((member) => ({ ...member }));
    for (const person of parsed.people) {
      const existing = next.find((member) => member.name.trim().toLocaleLowerCase() === person.name.toLocaleLowerCase());
      if (existing) existing.text = person.text;
      else next.push({ id: crypto.randomUUID(), ...person });
    }
    updateMembers(next);
    setTranscript('');
    setNotice(`已匯入 ${parsed.people.length} 位成員，請檢查後分析。`);
  }

  function setPreset(minutes: number) {
    setDurationHours(String(Math.floor(minutes / 60)));
    setDurationMinutes(String(minutes % 60));
    setSetupConfirmed(false);
  }

  function confirmSetup() {
    if (!rangeValid || totalDuration === undefined) {
      setNotice(!rangeValid ? '請填寫有效的活動開始與結束日期。' : '活動時長須介於 5 分鐘至 24 小時。');
      return;
    }
    updateEvent({ durationMinutes: totalDuration });
    setSetupConfirmed(true);
    setNotice('已確認活動日期範圍與持續時長。');
  }

  function parseReplies() {
    if (!validForAnalysis) return;
    const base: EventRecord = {
      ...currentEvent,
      durationMinutes: totalDuration!,
      participants: [],
      requiredParticipantIds: [],
      messages: []
    };
    const result = ingestMemberReplies(base, members, referenceDate || undefined);
    const analyzed = retainConfirmedSources(result, currentEvent, currentEvent.analysisContextKey === semanticContextKey(currentEvent, referenceDate));
    const participants = analyzed.participants.map((person) => ({ ...person, required: true }));
    updateEvent({
      participants,
      requiredParticipantIds: participants.map((person) => person.id),
      messages: analyzed.messages,
      durationMinutes: totalDuration!,
      memberInputs: members,
      analysisInput: JSON.stringify(members),
      analysisInputMode: 'members',
      analysisReferenceDate: referenceDate || undefined,
      analysisContextKey: semanticContextKey(currentEvent, referenceDate)
    });
    setQuestions(analyzed.unresolvedQuestions);
    setReviewIssues(analyzed.issues);
    setHasAnalyzed(true);
    setAnalysisSnapshot(analysisKey(semanticContextKey(currentEvent, referenceDate), JSON.stringify(members)));
    setNotice(`已辨識 ${participants.length} 位成員；尚未確認的內容不會列入共同時段。`);
  }

  async function copyResults() {
    if (stale || !matchingWindows.length || totalDuration === undefined) return;
    const current = event;
    if (!current) return;
    const lines = [
      `有空嗎｜${current.startDate}～${current.endDate}｜活動時長 ${formatDuration(totalDuration)}`,
      `已辨識 ${current.participants.length} 位成員`,
      ...matchingWindows.map((window) => `${dateTimeLabel(window.start, current.timeZone)} ${timeLabel(window.start, current.timeZone)}–${timeLabel(window.end, current.timeZone)}；可開始 ${timeLabel(window.legalStartBounds.earliest, current.timeZone)}–${timeLabel(window.legalStartBounds.latest, current.timeZone)}`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setNotice('已複製符合時長的共同時段。');
    } catch {
      setNotice('無法使用剪貼簿，請在「更多」下載文字結果。');
    }
  }

  function questionTimeValues(question: UnresolvedQuestion, timeZone: string) {
    const suggested = question.code === 'daypart-review' && question.status && question.start !== undefined && question.end !== undefined;
    const start = suggested ? timeLabel(question.start!, timeZone) : '';
    const end = suggested ? (DateTime.fromMillis(question.end!, { zone: timeZone }).toISODate() !== question.dateScope[0] && timeLabel(question.end!, timeZone) === '00:00'
      ? '24:00' : timeLabel(question.end!, timeZone)) : '';
    return questionTimes[question.sourceMessageId] ?? { start, end };
  }

  function confirmQuestion(question: UnresolvedQuestion) {
    const current = event;
    if (!current) return;
    const times = questionTimeValues(question, current.timeZone);
    if (!times?.start || !times.end || !question.dateScope.length || !question.participantId) {
      setNotice('請先補上明確日期與起訖時間；引用他人的回覆不會自動複製。');
      return;
    }
    const startMinute = parseClock(times.start);
    const endMinute = times.end === '24:00' ? 1440 : parseClock(times.end);
    if (startMinute === undefined || endMinute === undefined || (endMinute <= startMinute && !current.allowCrossMidnight)) {
      setNotice('請確認時間格式，結束時間必須晚於開始時間。');
      return;
    }
    const participant = current.participants.find((person) => person.id === question.participantId);
    if (!participant) return;
    const status = question.status ?? 'available';
    const additions = question.dateScope.flatMap((date) => {
      const start = DateTime.fromISO(date, { zone: current.timeZone }).startOf('day').plus({ minutes: startMinute }).toMillis();
      const end = DateTime.fromISO(date, { zone: current.timeZone }).startOf('day').plus({ minutes: endMinute <= startMinute ? endMinute + 1440 : endMinute }).toMillis();
      return end > start ? [{ start, end, status, confirmed: true, source: `reply:${participant.id}:${question.sourceText}` }] : [];
    });
    if (!additions.length) return;
    const confirmedFacts: SemanticFact[] = additions.map((interval) => ({
      participantId: participant.id,
      participantName: participant.name,
      sourceMessageId: question.sourceMessageId,
      source: question.sourceText,
      sourceSpan: { start: 0, end: question.sourceText.length },
      dateScope: [DateTime.fromMillis(interval.start, { zone: current.timeZone }).toISODate()!],
      status, start: interval.start, end: interval.end,
      certainty: 'confirmed', unresolvedFields: []
    }));
    const messages = current.messages.map((message) => message.id === question.sourceMessageId ? {
      ...message,
      issues: [],
      facts: [...(message.facts ?? []).filter((fact) => fact.certainty !== 'unresolved'), ...confirmedFacts]
    } : message);
    updateEvent({
      participants: current.participants.map((person) => person.id === participant.id ? { ...person, availability: [...person.availability, ...additions] } : person),
      messages
    });
    setQuestions((current) => current.filter((item) => item.sourceMessageId !== question.sourceMessageId));
    setReviewIssues((current) => current.filter((issue) => issue.source !== `${question.participantName}：${question.sourceText}`));
    setQuestionTimes((current) => { const next = { ...current }; delete next[question.sourceMessageId]; return next; });
    setNotice(`已確認 ${question.participantName} 的 ${question.dateScope.length} 個日期${status === 'unavailable' ? '不可用時段' : '空檔'}。`);
  }

  function addManualInterval(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const current = event;
    if (!current) return;
    const form = new FormData(e.currentTarget);
    const participantId = String(form.get('participant') ?? '');
    const date = String(form.get('date') ?? '');
    const startText = String(form.get('start') ?? '');
    const endText = String(form.get('end') ?? '');
    const participant = current.participants.find((person) => person.id === participantId);
    const start = makeLocalTime(date, startText, current.timeZone);
    const end = makeLocalTime(date, endText, current.timeZone);
    if (!participant || start === undefined || end === undefined || end <= start || date < current.startDate || date > current.endDate) {
      setNotice('手動時段無效，請檢查日期與起訖時間。');
      return;
    }
    updateEvent({ participants: current.participants.map((person) => person.id === participantId ? {
      ...person, availability: [...person.availability, { start, end, status: 'available', confirmed: true, source: '人工新增' }]
    } : person) });
    setNotice(`已為 ${participant.name} 新增確認時段。`);
  }

  function addManualParticipant() {
    const current = event;
    if (!current) return;
    const participant: ParticipantRecord = { id: crypto.randomUUID(), name: '新成員', required: true, availability: [] };
    updateEvent({
      participants: [...current.participants, participant],
      requiredParticipantIds: [...current.requiredParticipantIds, participant.id]
    });
  }

  async function importCsv(file?: File) {
    if (!file) return;
    const current = event;
    if (!current) return;
    const parsed = parseAvailabilityTable(await file.text());
    const participants = [...current.participants];
    for (const row of parsed.rows) {
      const participant = participants.find((person) => person.name === row.participantName) ?? (() => {
        const created: ParticipantRecord = { id: crypto.randomUUID(), name: row.participantName, required: true, availability: [] };
        participants.push(created);
        return created;
      })();
      const start = makeLocalTime(row.date, row.start, current.timeZone);
      const end = makeLocalTime(row.date, row.end, current.timeZone);
      if (start !== undefined && end !== undefined && end > start) participant.availability.push({ start, end, status: row.status, confirmed: row.status !== 'possible', source: `CSV：${row.source}` });
    }
    updateEvent({ participants, requiredParticipantIds: participants.map((person) => person.id) });
    setReviewIssues(parsed.issues);
    setNotice(`CSV 已匯入 ${parsed.rows.length} 筆空檔時段。`);
  }

  async function restoreBackup(file?: File) {
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      for (const saved of backup.events) await saveEvent(saved);
      const found = await listEvents();
      const restored = found[0] ?? currentEvent;
      setEvents(found);
      setEvent(restored);
      const restoredReferenceDate = restored.analysisReferenceDate ?? '';
      setMembers(restoreMembers(restored));
      setTranscript('');
      setReferenceDate(restoredReferenceDate);
      setQuestions(buildQuestions(restored.messages, restored.participants));
      setHasAnalyzed(restored.messages.length > 0);
      setSetupConfirmed(restored.messages.length > 0 && restored.analysisContextKey === semanticContextKey(restored, restoredReferenceDate));
      setDurationHours(String(Math.floor(restored.durationMinutes / 60)));
      setDurationMinutes(String(restored.durationMinutes % 60));
      setAnalysisSnapshot(savedAnalysisKey(restored));
      setNotice(`已還原 ${backup.events.length} 份統計。`);
    } catch {
      setNotice('備份檔格式或版本無效，沒有匯入資料。');
    }
  }

  function downloadMatchingCsv() {
    const current = event;
    if (!current || totalDuration === undefined) return;
    saveFile('有空嗎-完全符合時段.csv', buildMatchingWindowsCsv(matchingWindows, totalDuration, current.participants, current.timeZone), 'text/csv;charset=utf-8');
  }

  function downloadMatchingText() {
    const current = event;
    if (!current || totalDuration === undefined) return;
    saveFile('有空嗎-完全符合時段.txt', buildMatchingWindowsText(matchingWindows, totalDuration, current.startDate, current.endDate, current.participants, current.timeZone), 'text/plain;charset=utf-8');
  }

  function downloadSelectedCalendar() {
    const selected = selectedCalendarWindow;
    const current = event;
    if (!selected || !selectedCalendarStartIsValid || selectedCalendarStart === undefined || totalDuration === undefined || !current || stale) return;
    saveFile('有空嗎-所選活動時段.ics', buildIcs(current.title, selectedCalendarStart, selectedCalendarStart + totalDuration * 60_000, current.timeZone, current.participants.map((person) => person.name).join('、')), 'text/calendar;charset=utf-8');
  }

  return <main className="page-shell compact-shell">
    <header className="topbar">
      <a className="brand" href="#top" aria-label="有空嗎首頁"><span className="brand-mark">空</span><span><b>有空嗎</b><small>貼上回覆，找共同時段</small></span></a>
      <span className="local-note"><span className="status-dot" />資料只存在本機</span>
    </header>

    <section className="hero compact-hero" id="top">
      <div><p className="eyebrow">多人空檔統計</p><h1>找出大家都能完整參加的時段</h1>
        <p className="hero-copy">先設定活動日期範圍與持續時長，再貼上大家的空檔回覆。系統會找出全員都能完整參加的時段。</p></div>
    </section>

    <section className="panel activity-panel" aria-labelledby="activity-settings-title">
      <div className="section-head"><div><p className="eyebrow">第一步</p><h2 id="activity-settings-title">設定活動範圍與時長</h2></div></div>
      <div className="constraint-grid">
        <label className="field">活動開始日期<input type="date" aria-label="活動開始日期" value={event.startDate} onChange={(e) => { updateEvent({ startDate: e.target.value }); setSetupConfirmed(false); }} /></label>
        <label className="field">活動結束日期<input type="date" aria-label="活動結束日期" value={event.endDate} onChange={(e) => { updateEvent({ endDate: e.target.value }); setSetupConfirmed(false); }} /></label>
      </div>
      <p className="condition-summary">每日搜尋範圍：{dailyWindowLabel(event)} · 時區 {event.timeZone}</p>
      <div className="duration-block">
        <div className="duration-presets" role="group" aria-label="常用活動時長">
          {[60, 120, 180].map((minutes) => <button className={`button outline ${totalDuration === minutes ? 'selected-preset' : ''}`} key={minutes} type="button" aria-pressed={totalDuration === minutes} onClick={() => setPreset(minutes)}>{minutes / 60} 小時</button>)}
        </div>
        <div className="duration-custom">
          <label className="field">活動時長（小時）<input type="number" min="0" max="24" step="1" aria-label="活動時長（小時）" value={durationHours} onChange={(e) => { setDurationHours(e.target.value); setSetupConfirmed(false); }} /></label>
          <label className="field">活動時長（分鐘）<input type="number" min="0" max="59" step="1" aria-label="活動時長（分鐘）" value={durationMinutes} onChange={(e) => { setDurationMinutes(e.target.value); setSetupConfirmed(false); }} /></label>
        </div>
        {totalDuration === undefined && <p className="field-error" role="alert">活動時長須介於 5 分鐘至 24 小時。</p>}
      </div>
      <button className="button outline confirm-setup" type="button" disabled={!rangeValid || totalDuration === undefined} onClick={confirmSetup}>
        {setupConfirmed ? <Check size={17} /> : <CalendarDays size={17} />}{setupConfirmed ? '日期範圍與活動時長已確認' : '確認日期範圍與活動時長'}
      </button>
      {!rangeValid && <p className="field-error" role="alert">請選擇有效的日期範圍，結束日期不可早於開始日期。</p>}
    </section>

    <section className="panel replies-panel compact-replies">
      <div className="section-head"><div><p className="eyebrow">第二步</p><h2>逐人填寫空檔</h2></div>
        <button className="button mini outline" type="button" onClick={() => updateMembers([
          { id: crypto.randomUUID(), name: '小林', text: `${event.startDate} 下午2點到6點有空` },
          { id: crypto.randomUUID(), name: '阿明', text: `${event.startDate} 下午3點到7點可以` }
        ])}>填入範例</button>
      </div>
      <p className="muted">每位成員各有一個回覆欄位，可直接貼上多行文字。日期可用「12/25」或「25號」。</p>
      <aside className="quick-instructions" aria-labelledby="quick-instructions-title">
        <h3 id="quick-instructions-title">使用方式</h3>
        <ol>
          <li><b>設定活動日期與時長</b><span>選擇開始、結束日期，並確認活動需要持續多久。</span></li>
          <li><b>貼上每個人的回覆</b><span>輸入姓名後貼上該人的文字；可新增成員，或從整段聊天匯入。</span></li>
          <li><b>確認模糊時段</b><span>「下午到晚上」等詞會提供時間建議，確認後才計入。只有全員完整有空且符合活動時長的時段會列入結果。</span></li>
        </ol>
      </aside>
      <div className="member-input-list">{members.map((member, index) => <div className="member-input-card" key={member.id}>
        <div className="member-input-heading">
          <label className="field">成員 {index + 1} 姓名<input aria-label={`成員 ${index + 1} 姓名`} value={member.name} placeholder="例如 小林" onChange={(e) => updateMembers(members.map((item) => item.id === member.id ? { ...item, name: e.target.value } : item))} /></label>
          {members.length > 1 && <button className="icon-button danger" type="button" aria-label={`移除成員 ${index + 1}`} onClick={() => updateMembers(members.filter((item) => item.id !== member.id))}><Trash2 size={17} /></button>}
        </div>
        <label className="field">空檔回覆<textarea aria-label={`成員 ${index + 1} 空檔回覆`} rows={3} placeholder={'25號 下午到晚上\n27號 20:00後'} value={member.text} onChange={(e) => updateMembers(members.map((item) => item.id === member.id ? { ...item, text: e.target.value } : item))} /></label>
      </div>)}</div>
      <button className="button outline add-member" type="button" onClick={() => updateMembers([...members, emptyMember()])}><Plus size={17} />新增成員</button>
      <details className="bulk-import"><summary>從整段聊天文字匯入</summary>
        <p className="muted small">每位成員以「姓名：」開頭，後續可換行。同名成員的回覆會更新。</p>
        <label className="field">整段聊天文字<textarea aria-label="整段聊天文字" rows={5} value={transcript} onChange={(e) => setTranscript(e.target.value)} placeholder={'小林：25號 下午到晚上\n阿明：25號 20:00後'} /></label>
        <button className="button outline" type="button" disabled={!transcript.trim()} onClick={importTranscript}>匯入成員</button>
      </details>
      <div className="quick-actions compact-actions">
        <button className="button primary parse-button" type="button" disabled={!validForAnalysis} onClick={parseReplies}><CalendarDays size={17} />找出符合時長的共同時段</button>
        {!setupConfirmed && <span className="muted small">先確認活動日期範圍與持續時長。</span>}
      </div>
    </section>

    {hasAnalyzed && <section className="analysis-results" aria-live="polite">
      {stale ? <div className="panel stale-banner" role="status">內容或活動條件已變更，請重新分析；舊結果的複製與匯出已停用。</div> : <>
        <details className="panel member-summary"><summary>已辨識 {event.participants.length} 位成員</summary><ul>{event.participants.map((person) => <li key={person.id}>{person.name}</li>)}</ul></details>
        {questions.length > 0 && <section className="panel review-panel"><div className="section-head"><div><p className="eyebrow">人工校對</p><h2>待確認內容 · {questions.length} 則</h2></div></div>
          <ul>{questions.map((question) => <li key={question.sourceMessageId} className="clarification-card">
            <b>{question.message}</b>
            <small>原文：{question.sourceText}</small>
            {question.dateScope.length > 0 && <p className="clarification-dates">已識別日期：{question.dateScope.map((date) => DateTime.fromISO(date, { zone: 'UTC' }).toFormat('M/d')).join('、')}</p>}
            {(question.unresolvedFields.includes('startTime') || question.unresolvedFields.includes('endTime')) && question.dateScope.length > 0 && question.participantId
              ? <div className="clarification-fields">
                <label className="field">確認開始時間<input type="time" aria-label="確認開始時間" value={questionTimeValues(question, event.timeZone).start} onChange={(e) => setQuestionTimes((current) => ({ ...current, [question.sourceMessageId]: { ...questionTimeValues(question, event.timeZone), start: e.target.value } }))} /></label>
                <label className="field">確認結束時間<input type="text" inputMode="numeric" aria-label="確認結束時間" placeholder="例如 18:00 或 24:00" value={questionTimeValues(question, event.timeZone).end} onChange={(e) => setQuestionTimes((current) => ({ ...current, [question.sourceMessageId]: { ...questionTimeValues(question, event.timeZone), end: e.target.value } }))} /></label>
                <button className="button mini outline" type="button" onClick={() => confirmQuestion(question)}>確認此時段</button>
              </div>
              : <p className="muted small">請在原文補上明確日期與時段後重新分析；系統不會代替你猜測。</p>}
          </li>)}</ul>
        </section>}
        <section className="panel matching-results">
          <div className="section-head"><div><p className="eyebrow">完整符合</p><h2>全員共同空檔</h2></div><span className="result-count">活動時長 {totalDuration ? formatDuration(totalDuration) : '未設定'}</span></div>
          {matchingWindows.length > 0 ? <>
            <div className="common-interval-list">{matchingWindows.map((window) => <article className="common-interval matching-window" key={`${window.start}-${window.end}`}>
              <strong>{dateTimeLabel(window.start, event.timeZone)}</strong><strong>{timeLabel(window.start, event.timeZone)}–{timeLabel(window.end, event.timeZone)}</strong>
              <small>活動需 {formatDuration(totalDuration!)}，可開始時間 {timeLabel(window.legalStartBounds.earliest, event.timeZone)}–{timeLabel(window.legalStartBounds.latest, event.timeZone)}</small>
            </article>)}</div>
            <p className="muted result-participant-count">{event.participants.length}/{event.participants.length} 位已辨識成員全程有空</p>
            <button className="button primary copy-results" type="button" disabled={!matchingWindows.length || stale} onClick={() => void copyResults()}><ClipboardCopy size={17} />複製結果</button>
          </> : <div className="result-empty">{questions.length ? '尚有內容待確認，確認後才會更新共同時段。' : '確認後目前沒有足夠長的全員共同空檔。'}</div>}
        </section>
      </>}
    </section>}

    <details className="panel more-tools">
      <summary>更多：成員校對、匯入、匯出與備份</summary>
      <div className="more-content">
        <label className="field">統計名稱<input aria-label="統計名稱" value={event.title} onChange={(e) => updateEvent({ title: e.target.value })} /></label>
        <div className="more-row">
          <label className="button outline upload-label"><FileUp size={16} />匯入 CSV/TSV<input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={(e) => void importCsv(e.target.files?.[0])} /></label>
          <label className="button outline upload-label"><Download size={16} />還原統計備份<input type="file" accept="application/json,.json" onChange={(e) => void restoreBackup(e.target.files?.[0])} /></label>
          <button className="button outline" type="button" disabled={!matchingWindows.length || stale} onClick={downloadMatchingText}>下載共同時段文字</button>
          <button className="button outline" type="button" disabled={!matchingWindows.length || stale} onClick={downloadMatchingCsv}>下載完全符合時段 CSV</button>
          <button className="button outline" type="button" onClick={() => saveFile('有空嗎-本機備份.json', createBackup([...events.filter((saved) => saved.id !== event.id), event]), 'application/json')}><Download size={16} />下載本機備份</button>
        </div>
        {matchingWindows.length > 0 && <details className="more-section calendar-export"><summary>選擇開始時間並加入行事曆</summary><div className="field-grid">
          <label className="field">選擇共同時段<select aria-label="選擇共同時段" value={selectedCalendarWindowId} onChange={(e) => setCalendarWindowId(e.target.value)}>
            <option value="" disabled>選擇日期與共同空檔</option>
            {matchingWindows.map((window) => <option value={matchingWindowId(window)} key={matchingWindowId(window)}>{dateTimeLabel(window.start, event.timeZone)} {timeLabel(window.start, event.timeZone)}–{timeLabel(window.end, event.timeZone)}；可開始 {timeLabel(window.legalStartBounds.earliest, event.timeZone)}–{timeLabel(window.legalStartBounds.latest, event.timeZone)}</option>)}
          </select></label>
          {selectedCalendarWindow && <label className="field">活動開始時間（{event.timeZone}）<input type="datetime-local" step="60" aria-label={`活動開始時間（${event.timeZone}）`} min={dateTimeInputValue(selectedCalendarWindow.legalStartBounds.earliest, event.timeZone)} max={dateTimeInputValue(selectedCalendarWindow.legalStartBounds.latest, event.timeZone)} value={selectedCalendarStartText} onChange={(e) => setCalendarStartTimes((current) => ({ ...current, [selectedCalendarWindowId]: e.target.value }))} /><small>可在完全空檔內任選開始時間；行事曆活動長度為 {totalDuration ? formatDuration(totalDuration) : '已設定時長'}。</small></label>}
          <button className="button outline" type="button" disabled={!selectedCalendarStartIsValid || stale} onClick={downloadSelectedCalendar}><Download size={16} />下載所選時段行事曆</button>
        </div></details>}
        {hasAnalyzed && <details className="more-section"><summary>成員空檔與手動修正</summary>
          <div className="participant-list">{event.participants.map((person) => <article className="participant-card" key={person.id}>
            <div className="participant-heading"><label className="field name-field">姓名<input value={person.name} onChange={(e) => updateEvent({ participants: event.participants.map((item) => item.id === person.id ? { ...item, name: e.target.value } : item) })} /></label><button className="icon-button danger" aria-label={`移除 ${person.name}`} onClick={() => updateEvent({ participants: event.participants.filter((item) => item.id !== person.id), requiredParticipantIds: event.requiredParticipantIds.filter((id) => id !== person.id) })}><Trash2 size={16} /></button></div>
            <ul className="interval-list">{person.availability.map((interval, index) => <li key={`${interval.source}-${index}`} className={interval.confirmed && interval.status === 'available' ? 'confirmed' : 'needs-review'}>
              <div><strong>{dateTimeLabel(interval.start, event.timeZone)} {timeLabel(interval.start, event.timeZone)}–{timeLabel(interval.end, event.timeZone)}</strong><small>{interval.status === 'unavailable' ? '不方便' : interval.status === 'possible' ? '可能有空' : interval.confirmed ? '確認有空' : '待確認'}</small></div>
              {interval.status !== 'unavailable' && (!interval.confirmed || interval.status === 'possible') && <button className="button mini outline" onClick={() => updateEvent({ participants: event.participants.map((item) => item.id === person.id ? { ...item, availability: item.availability.map((entry, current) => current === index ? { ...entry, status: 'available', confirmed: true } : entry) } : item) })}><Check size={14} />確認為有空</button>}
              <button className="icon-button danger" aria-label="刪除此時段" onClick={() => updateEvent({ participants: event.participants.map((item) => item.id === person.id ? { ...item, availability: item.availability.filter((_, current) => current !== index) } : item) })}><Trash2 size={15} /></button>
            </li>)}</ul>
          </article>)}</div>
          <button className="button outline manual-add-participant" type="button" onClick={addManualParticipant}><Plus size={16} />新增成員</button>
          <form className="manual-form" onSubmit={addManualInterval}><h3>手動新增確認空檔</h3><div className="manual-grid">
            <label className="field">成員<select name="participant" aria-label="成員" defaultValue=""><option value="">選擇成員</option>{event.participants.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
            <label className="field">日期<input name="date" type="date" defaultValue={event.startDate} /></label>
            <label className="field">開始<input name="start" type="time" defaultValue="09:00" /></label>
            <label className="field">結束<input name="end" type="time" defaultValue="10:00" /></label>
            <button className="button outline" type="submit"><Plus size={16} />新增空檔</button>
          </div></form>
        </details>}
        <details className="more-section"><summary>時區與每日搜尋範圍：{dailyWindowLabel(event)}</summary><div className="field-grid">
          <label className="field">顯示時區<input aria-label="顯示時區" value={event.timeZone} onChange={(e) => { updateEvent({ timeZone: e.target.value }); setSetupConfirmed(false); }} /><small>例如 Asia/Taipei。</small></label>
          <label className="field">每日開始時間<input type="time" aria-label="每日開始時間" value={clockFromMinute(event.dayWindow.startMinute)} onChange={(e) => { const minute = parseClock(e.target.value); if (minute !== undefined && minute < event.dayWindow.endMinute) updateEvent({ dayWindow: { ...event.dayWindow, startMinute: minute } }); setSetupConfirmed(false); }} /></label>
          <label className="field">每日結束時間<input type="text" inputMode="numeric" aria-label="每日結束時間" value={clockFromMinute(event.dayWindow.endMinute % 1440)} onChange={(e) => { const minute = parseDailyWindowEnd(e.target.value, event.dayWindow.startMinute, event.allowCrossMidnight); if (minute !== undefined && minute > event.dayWindow.startMinute) updateEvent({ dayWindow: { ...event.dayWindow, endMinute: minute } }); setSetupConfirmed(false); }} /><small>可填 24:00 表示當日結束；跨日請開啟下方選項。</small></label>
          <label className="field">相對日期參考日<input type="date" aria-label="相對日期參考日" value={referenceDate} onChange={(e) => { setReferenceDate(e.target.value); setSetupConfirmed(false); }} /></label>
          <label className="check-field"><input type="checkbox" checked={event.allowCrossMidnight} onChange={(e) => { const enabled = e.target.checked; const currentEnd = event.dayWindow.endMinute; const nextEnd = enabled ? (currentEnd <= event.dayWindow.startMinute ? currentEnd + 1440 : currentEnd) : currentEnd > 1440 ? currentEnd % 1440 : currentEnd; if (!enabled && nextEnd <= event.dayWindow.startMinute) { setNotice('每日結束時間早於開始時間；請先調整每日範圍。'); return; } updateEvent({ allowCrossMidnight: enabled, dayWindow: { ...event.dayWindow, endMinute: nextEnd } }); setSetupConfirmed(false); }} />允許時段跨午夜</label>
        </div></details>
        {reviewIssues.length > 0 && <details className="more-section"><summary>解析細節與提醒（{reviewIssues.length}）</summary><ul className="review-details">{reviewIssues.map((issue, index) => <li key={`${issue.code}-${index}`}><b>{issue.message}</b><small>原文：{issue.source}</small></li>)}</ul></details>}
        <div className="more-row">
          <button className="button outline" type="button" onClick={() => setHistoryOpen(!historyOpen)}><CalendarDays size={16} />統計紀錄</button>
          <button className="button outline" type="button" onClick={async () => { const created = newEvent(); await saveEvent(created); const found = await listEvents(); setEvents(found); setEvent(created); setTranscript(''); setMembers(restoreMembers(created)); setReferenceDate(''); setQuestions([]); setReviewIssues([]); setHasAnalyzed(false); setAnalysisSnapshot(''); setSetupConfirmed(false); setDurationHours('2'); setDurationMinutes('0'); setHistoryOpen(false); }}>新增統計</button>
          <button className="text-button clear-data" type="button" onClick={async () => { if (!window.confirm('確定清除此裝置儲存的所有統計、貼上文字和校對結果？此動作無法復原。')) return; await clearAllEvents(); setEvents([]); setEvent(null); setHasCleared(true); }}>清除本機資料</button>
        </div>
        {historyOpen && <div className="history-list">{events.map((saved) => <div className="history-row" key={saved.id}><button className="text-button" onClick={() => { setEvent(saved); const savedReferenceDate = saved.analysisReferenceDate ?? ''; setMembers(restoreMembers(saved)); setTranscript(''); setReferenceDate(savedReferenceDate); setDurationHours(String(Math.floor(saved.durationMinutes / 60))); setDurationMinutes(String(saved.durationMinutes % 60)); setQuestions(buildQuestions(saved.messages, saved.participants)); setHasAnalyzed(saved.messages.length > 0); setSetupConfirmed(saved.messages.length > 0 && saved.analysisContextKey === semanticContextKey(saved, savedReferenceDate)); setAnalysisSnapshot(savedAnalysisKey(saved)); setHistoryOpen(false); }}>{saved.startDate}～{saved.endDate}<small>{saved.participants.length} 位成員</small></button><button className="icon-button danger" aria-label="刪除這份統計" onClick={async () => { await deleteEvent(saved.id); const found = await listEvents(); setEvents(found); if (event.id === saved.id) setEvent(found[0] ?? null); }}><Trash2 size={15} /></button></div>)}</div>}
      </div>
    </details>

    <footer className="page-footer compact-footer"><span>{notice}</span><span>離線可用 · 免登入 · 回覆不會上傳</span><span className="creator-signature"><span>茶茶茶Bass</span><a className="creator-social-link" href="https://space.bilibili.com/324972877" target="_blank" rel="noopener noreferrer" aria-label="茶茶茶Bass 的 Bilibili 主頁" title="Bilibili"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5 10.5 7M16 4.5 13.5 7M6 8h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" fill="currentColor"/><path d="M9 12v3m6-3v3" stroke="white" strokeWidth="1.7" strokeLinecap="round"/></svg></a><a className="creator-social-link" href="https://www.youtube.com/@TeaaaBass" target="_blank" rel="noopener noreferrer" aria-label="茶茶茶Bass 的 YouTube 主頁" title="YouTube"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.6 3.6 12 3.6 12 3.6s-7.6 0-9.4.5A3 3 0 0 0 .5 6.2C0 8 0 12 0 12s0 4 .5 5.8a3 3 0 0 0 2.1 2.1c1.8.5 9.4.5 9.4.5s7.6 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.8.5-5.8.5-5.8s0-4-.5-5.8Z" fill="currentColor"/><path d="m9.6 15.5 6.3-3.5-6.3-3.5v7Z" fill="white"/></svg></a></span></footer>
  </main>;
}

function parseClock(value: string): number | undefined {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : undefined;
}

function clockFromMinute(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

function dailyWindowLabel(event: EventRecord): string {
  const end = event.dayWindow.endMinute;
  const endLabel = end === 1440 ? '24:00' : `${clockFromMinute(end % 1440)}${end > 1440 ? '（隔日）' : ''}`;
  return `${clockFromMinute(event.dayWindow.startMinute)}–${endLabel}`;
}

function parseDailyWindowEnd(value: string, startMinute: number, allowCrossMidnight: boolean): number | undefined {
  if (value === '24:00') return 1440;
  const minute = parseClock(value);
  if (minute === undefined) return undefined;
  return minute <= startMinute && allowCrossMidnight ? minute + 1440 : minute;
}

function makeLocalTime(date: string, time: string, timeZone: string): number | undefined {
  const minute = parseClock(time);
  if (!date || minute === undefined) return undefined;
  const local = DateTime.fromISO(date, { zone: timeZone }).startOf('day').plus({ minutes: minute });
  return local.isValid && local.getPossibleOffsets().length === 1 ? local.toMillis() : undefined;
}

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder} 分鐘`;
  return remainder ? `${hours} 小時 ${remainder} 分鐘` : `${hours} 小時`;
}

export default App;
