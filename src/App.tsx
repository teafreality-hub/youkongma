import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Check, ClipboardCopy, Download, FileUp, Plus, Trash2, Users } from 'lucide-react';
import { DateTime } from 'luxon';
import type { CandidateSlot, ParseIssue, ParticipantSchedule } from './core/types';
import { ingestTranscript } from './core/ingest';
import { EventSchema, type EventRecord, type ParticipantRecord } from './core/models';
import { findCandidateSlots } from './core/scheduling';
import { findCommonAvailability } from './core/common-availability';
import { resolveQuickInput } from './core/quick-input';
import { createBackup, parseBackup } from './storage/backup';
import { clearAllEvents, deleteEvent, listEvents, saveEvent } from './storage/db';
import { buildCsv, buildIcs, buildPlainText } from './import-export/export';
import { parseAvailabilityTable } from './import-export/table';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Taipei';

function newEvent(): EventRecord {
  const today = DateTime.now().setZone(zone).toISODate() ?? '2026-01-01';
  return {
    id: crypto.randomUUID(), title: '共同空檔統計', startDate: today,
    endDate: DateTime.fromISO(today, { zone: 'UTC' }).plus({ days: 7 }).toISODate()!,
    timeZone: zone, durationMinutes: 120, stepMinutes: 15,
    dayWindow: { startMinute: 540, endMinute: 1380 }, allowCrossMidnight: false,
    requiredParticipantIds: [], participants: [], messages: [], createdAt: Date.now(), updatedAt: Date.now()
  };
}

function saveFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = name; anchor.click();
  URL.revokeObjectURL(url);
}

function eventDays(event: EventRecord): string[] {
  const start = DateTime.fromISO(event.startDate, { zone: 'UTC' });
  const end = DateTime.fromISO(event.endDate, { zone: 'UTC' });
  if (!start.isValid || !end.isValid || end < start || end.diff(start, 'days').days >= 366) return [];
  const dates: string[] = [];
  for (let date = start; date <= end; date = date.plus({ days: 1 })) dates.push(date.toISODate()!);
  return dates;
}

function localInterval(date: string, minute: number, timeZone: string): number {
  return DateTime.fromISO(date, { zone: timeZone }).startOf('day').plus({ minutes: minute }).toMillis();
}

function dateTimeLabel(value: number, timeZone: string): string {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('M/d (ccc) HH:mm');
}

function clockValue(value: number, timeZone: string): string {
  return DateTime.fromMillis(value, { zone: timeZone }).toFormat('HH:mm');
}

function setTimeOnDate(date: string, time: string, timeZone: string): number | null {
  const [hour, minute] = time.split(':').map(Number);
  const value = DateTime.fromISO(date, { zone: timeZone }).set({ hour, minute, second: 0, millisecond: 0 });
  return value.isValid && value.getPossibleOffsets().length === 1 ? value.toMillis() : null;
}

function App() {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [event, setEvent] = useState<EventRecord | null>(null);
  const [transcript, setTranscript] = useState('');
  const [referenceDate, setReferenceDate] = useState('');
  const [reviewIssues, setReviewIssues] = useState<ParseIssue[]>([]);
  const [notice, setNotice] = useState('資料只儲存在這部裝置的瀏覽器中。');
  const [manualParticipant, setManualParticipant] = useState('');
  const [manualDate, setManualDate] = useState('');
  const [manualStart, setManualStart] = useState('09:00');
  const [manualEnd, setManualEnd] = useState('10:00');
  const [showHistory, setShowHistory] = useState(false);
  const [hasCleared, setHasCleared] = useState(false);

  useEffect(() => {
    void (async () => {
      let found = await listEvents();
      if (!found.length) {
        const initial = newEvent();
        await saveEvent(initial);
        found = [initial];
      }
      setEvents(found);
      setEvent(found[0]!);
      setReferenceDate('');
      setManualDate(found[0]!.startDate);
    })();
  }, []);

  useEffect(() => {
    if (!event) return;
    const timer = window.setTimeout(() => {
      try {
        const next = EventSchema.parse({ ...event, updatedAt: Date.now() });
        void saveEvent(next).then(async () => setEvents(await listEvents()));
        setNotice('已儲存在這部裝置。');
      } catch {
        setNotice('請先補齊有效的活動設定，這些變更才會儲存。');
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [event]);

  const commonIntervals = useMemo(() => event ? findCommonAvailability(event.participants, event.requiredParticipantIds) : [], [event]);

  const slots = useMemo(() => {
    if (!event) return [];
    const result: CandidateSlot[] = [];
    for (const date of eventDays(event)) {
      const start = localInterval(date, event.dayWindow.startMinute, event.timeZone);
      const end = localInterval(date, event.dayWindow.endMinute, event.timeZone);
      result.push(...findCandidateSlots({
        participants: event.participants.map((person): ParticipantSchedule => ({
          id: person.id, name: person.name, required: person.required,
          availability: person.availability.map((interval) => ({
            start: interval.start, end: interval.end, status: interval.status,
            confirmed: interval.confirmed, source: interval.source,
            ...(interval.preference !== undefined ? { preference: interval.preference } : {})
          }))
        })),
        window: { start, end },
        durationMs: event.durationMinutes * 60_000,
        stepMs: event.stepMinutes * 60_000,
        requiredParticipantIds: event.requiredParticipantIds
      }));
    }
    return result.sort((a, b) => Number(b.requiredPresent) - Number(a.requiredPresent) || b.attendingIds.length - a.attendingIds.length || b.preferenceScore - a.preferenceScore || a.start - b.start);
  }, [event]);

  if (!event && hasCleared) return <main className="page-shell cleared-page"><section className="panel"><p className="eyebrow">本機資料</p><h1>活動資料已清除</h1><p className="muted">活動、回覆及校對結果已從這部裝置移除。</p><button className="button primary" onClick={async () => { const created = newEvent(); await saveEvent(created); setEvents([created]); setEvent(created); setReferenceDate(''); setManualDate(created.startDate); setHasCleared(false); }}><Plus size={17} />建立新統計</button></section></main>;
  if (!event) return <main className="loading">正在開啟本機行程…</main>;
  const currentEvent = event;

  const update = (partial: Partial<EventRecord>) => setEvent((current) => current ? { ...current, ...partial, updatedAt: Date.now() } : current);
  const updateParticipant = (id: string, patch: Partial<ParticipantRecord>) => update({ participants: currentEvent.participants.map((person) => person.id === id ? { ...person, ...patch } : person) });
  const totalMessages = event.messages.length;
  const commonRequiredCount = event.requiredParticipantIds.length || event.participants.length;
  const commonHeading = commonRequiredCount === event.participants.length ? '全員共同空檔' : '必要出席者共同空檔';
  const commonAttendanceLabel = commonRequiredCount === event.participants.length
    ? `${commonRequiredCount}/${event.participants.length} 位確認有空`
    : `${commonRequiredCount} 位必要出席者確認有空`;

  function parseReplies() {
    const today = DateTime.now().setZone(currentEvent.timeZone).toISODate() ?? currentEvent.startDate;
    const resolved = resolveQuickInput(transcript, today);
    if (!resolved.ok) {
      setReviewIssues([{ code: 'range-review', message: resolved.message, source: transcript.trim() || '（尚未貼上內容）', severity: 'review' }]);
      setNotice(resolved.message);
      return;
    }

    const base: EventRecord = {
      ...currentEvent,
      startDate: resolved.startDate,
      endDate: resolved.endDate,
      participants: [],
      requiredParticipantIds: [],
      messages: []
    };
    const result = ingestTranscript(base, resolved.transcript, referenceDate || undefined);
    const participants = result.participants.map((person) => ({ ...person, required: true }));
    update({
      startDate: resolved.startDate,
      endDate: resolved.endDate,
      participants,
      requiredParticipantIds: participants.map((person) => person.id),
      messages: result.messages
    });
    setManualDate(resolved.startDate);
    setReviewIssues(result.issues);
    setNotice(`已讀取 ${result.messages.length} 則回覆；所有成員先列為必要出席，請校對待確認內容。`);
  }

  function addManualInterval(e: FormEvent) {
    e.preventDefault();
    const base = currentEvent;
    const participant = base.participants.find((person) => person.id === manualParticipant);
    const start = setTimeOnDate(manualDate, manualStart, base.timeZone);
    const end = setTimeOnDate(manualDate, manualEnd, base.timeZone);
    if (!participant || start === null || end === null || end <= start || manualDate < base.startDate || manualDate > base.endDate) {
      setNotice('手動時段無效，請確認日期與結束時間。'); return;
    }
    updateParticipant(participant.id, { availability: [...participant.availability, { start, end, status: 'available', confirmed: true, source: '人工新增' }] });
    setNotice(`已加入 ${participant.name} 的確認時段。`);
  }

  function confirmInterval(person: ParticipantRecord, index: number) {
    updateParticipant(person.id, { availability: person.availability.map((interval, current) => current === index ? { ...interval, status: 'available', confirmed: true } : interval) });
  }

  function importCsv(file?: File) {
    if (!file) return;
    const base = currentEvent;
    void file.text().then((text) => {
      const parsed = parseAvailabilityTable(text);
      const people = [...base.participants];
      for (const row of parsed.rows) {
        const person = people.find((candidate) => candidate.name === row.participantName) ?? (() => {
          const created: ParticipantRecord = { id: crypto.randomUUID(), name: row.participantName, required: false, availability: [] };
          people.push(created); return created;
        })();
        const start = setTimeOnDate(row.date, row.start === '24:00' ? '00:00' : row.start, base.timeZone);
        const end = row.end === '24:00' ? localInterval(row.date, 1440, base.timeZone) : setTimeOnDate(row.date, row.end, base.timeZone);
        if (start !== null && end !== null && end > start) person.availability.push({ start, end, status: row.status, confirmed: row.status !== 'possible', source: `CSV：${row.source}` });
      }
      update({ participants: people });
      setReviewIssues(parsed.issues);
      setNotice(`CSV 匯入 ${parsed.rows.length} 筆時段。`);
    });
  }

  async function restoreBackup(file?: File) {
    if (!file) return;
    const base = currentEvent;
    try {
      const backup = parseBackup(await file.text());
      for (const saved of backup.events) await saveEvent(saved);
      const found = await listEvents(); setEvents(found); setEvent(found[0] ?? base);
      setNotice(`已還原 ${backup.events.length} 個活動。`);
    } catch {
      setNotice('備份檔格式或版本無效，沒有匯入資料。');
    }
  }

  function exportImage(slot: CandidateSlot) {
    const base = currentEvent;
    const canvas = document.createElement('canvas'); canvas.width = 1000; canvas.height = 560;
    const context = canvas.getContext('2d'); if (!context) return;
    context.fillStyle = '#f7f4ed'; context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#264238'; context.font = 'bold 48px sans-serif'; context.fillText(base.title, 72, 110);
    context.fillStyle = '#586a60'; context.font = '30px sans-serif'; context.fillText(dateTimeLabel(slot.start, base.timeZone), 72, 195);
    context.fillStyle = '#162b22'; context.font = 'bold 64px sans-serif';
    context.fillText(`${clockValue(slot.start, base.timeZone)}–${clockValue(slot.end, base.timeZone)}`, 72, 295);
    context.font = '32px sans-serif'; context.fillText(`確定有空 ${slot.attendingIds.length}/${base.participants.length} 人`, 72, 380);
    const names = slot.attendingIds.map((id) => base.participants.find((p) => p.id === id)?.name).filter(Boolean).join('、');
    context.fillText(names || '尚無確認出席者', 72, 440);
    context.font = '22px sans-serif'; context.fillStyle = '#718078'; context.fillText('由「有空嗎」整理 · 結果可供確認', 72, 510);
    canvas.toBlob((blob) => { if (blob) { const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = '有空嗎-推薦時段.png'; link.click(); URL.revokeObjectURL(url); } });
  }

  function exportIcs(slot: CandidateSlot) {
    const base = currentEvent;
    saveFile('有空嗎-推薦時段.ics', buildIcs(base.title, slot.start, slot.end, base.timeZone, slot.attendingIds.map((id) => base.participants.find((person) => person.id === id)?.name).filter(Boolean).join('、')), 'text/calendar;charset=utf-8');
  }

  const topSlots = slots.slice(0, 60);
  const heatHours = Array.from({ length: Math.ceil((currentEvent.dayWindow.endMinute - currentEvent.dayWindow.startMinute) / 60) }, (_, index) => currentEvent.dayWindow.startMinute + index * 60);
  function bestSlotInHour(date: string, hourStartMinute: number) {
    const bucketStart = localInterval(date, hourStartMinute, currentEvent.timeZone);
    return slots.filter((slot) => slot.start >= bucketStart && slot.start < bucketStart + 60 * 60_000)
      .sort((left, right) => right.attendingIds.length - left.attendingIds.length || left.start - right.start)[0];
  }
  return <main className="page-shell">
    <header className="topbar">
      <a className="brand" href="#top" aria-label="有空嗎首頁"><span className="brand-mark">空</span><span><b>有空嗎</b><small>把大家的時間排在一起</small></span></a>
      <div className="top-actions">
        <span className="local-note"><span className="status-dot" />本機保存</span>
        <button className="button quiet" onClick={() => { setShowHistory(!showHistory); void listEvents().then(setEvents); }}><CalendarDays size={17} />活動紀錄</button>
        <button className="button primary" onClick={async () => { const created = newEvent(); await saveEvent(created); const found = await listEvents(); setEvents(found); setEvent(created); setReferenceDate(''); setManualDate(created.startDate); setReviewIssues([]); setTranscript(''); }}><Plus size={17} />新增統計</button>
      </div>
    </header>
    {showHistory && <section className="history panel"><div className="section-head"><div><p className="eyebrow">本機統計</p><h2>活動紀錄</h2></div><button className="icon-button" aria-label="關閉活動紀錄" onClick={() => setShowHistory(false)}>×</button></div>{events.map((saved) => <div className="history-row" key={saved.id}><button className="text-button" onClick={() => { setEvent(saved); setReferenceDate(''); setManualDate(saved.startDate); setTranscript(''); setReviewIssues([]); setShowHistory(false); }}>{saved.title}<small>{saved.startDate} – {saved.endDate}</small></button><button className="icon-button danger" aria-label={`刪除 ${saved.title}`} onClick={async () => { await deleteEvent(saved.id); const found = await listEvents(); setEvents(found); if (saved.id === event.id) setEvent(found[0] ?? newEvent()); }}> <Trash2 size={16} /></button></div>)}</section>}
    <section className="hero" id="top"><div><p className="eyebrow">共同時間整理器</p><h1><span className="sr-only">有空嗎 </span>把回覆貼上，<br className="desktop-break" />直接找出共同空檔。</h1><p className="hero-copy">日期範圍會從貼上的內容辨識；模糊時段先校對，不會直接算進結果。</p></div><div className="hero-card"><div className="hero-card-top"><span className="calendar-icon"><CalendarDays size={20} /></span><span>統計日期</span></div><strong>{event.participants.length ? <>{event.startDate} <i>→</i> {event.endDate}</> : '從貼上的內容辨識'}</strong><span className="hero-card-bottom">資料只留在你的瀏覽器</span></div></section>
    <div className="layout">
      <section className="panel replies-panel">
        <div className="section-head"><div><p className="eyebrow">直接開始</p><h2>貼上大家的回覆</h2></div></div>
        <p className="muted">第一行可填日期範圍；若沒填，會從回覆裡的明確日期推算。每位成員一行，例如「小林：12/21 下午2點到5點有空」。</p>
        <aside className="quick-instructions" aria-labelledby="quick-instructions-title">
          <h3 id="quick-instructions-title">使用方式</h3>
          <ol>
            <li><b>收集回覆</b><span>每人一行寫姓名和日期時段，例如：小林：12/21 下午2點到5點有空。</span></li>
            <li><b>標明範圍</b><span>第一行可寫「統計範圍：12/21～12/31」；若省略，回覆要寫明日期。</span></li>
            <li><b>查看結果</b><span>貼上後按下方按鈕；待確認的時段先校對，不會直接列為有空。</span></li>
          </ol>
        </aside>
        <label className="field">回覆內容<textarea aria-label="回覆內容" rows={7} placeholder={'統計範圍：12/21～12/31\n小林：12/21 下午2點到5點有空\n阿明：12/21 下午3點到6點可以'} value={transcript} onChange={(e) => setTranscript(e.target.value)} /></label>
        <div className="quick-actions"><button className="button primary parse-button" onClick={parseReplies}><CalendarDays size={17} />找出共同空檔</button><div className="import-row"><div className="upload-buttons"><label className="button outline upload-label"><FileUp size={16} />匯入文字檔<input type="file" accept=".txt,text/plain" onChange={(e) => { const file = e.target.files?.[0]; if (file) void file.text().then(setTranscript); }} /></label><label className="button outline upload-label"><FileUp size={16} />匯入 CSV/TSV<input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={(e) => importCsv(e.target.files?.[0])} /></label></div><span>也可直接貼上聊天紀錄或表格文字</span></div></div>
      </section>

      <details className="panel setup-panel advanced-settings">
        <summary className="advanced-summary">進階設定（選填）：日期、活動長度與參考日</summary>
        <div className="field-grid">
          <label className="field full">活動名稱<input aria-label="活動名稱" value={event.title} onChange={(e) => update({ title: e.target.value })} /></label>
          <label className="field">開始日期<input type="date" aria-label="開始日期" value={event.startDate} onChange={(e) => { update({ startDate: e.target.value }); setManualDate(e.target.value); }} /></label>
          <label className="field">結束日期<input type="date" aria-label="結束日期" value={event.endDate} onChange={(e) => update({ endDate: e.target.value })} /></label>
          <label className="field">活動長度（分鐘）<input type="number" min="5" max="1440" step="5" value={event.durationMinutes} onChange={(e) => update({ durationMinutes: Number(e.target.value) })} /></label>
          <label className="field">建議間隔（分鐘）<input type="number" min="5" max="1440" step="5" value={event.stepMinutes} onChange={(e) => update({ stepMinutes: Number(e.target.value) })} /></label>
          <label className="field">每天從<input type="time" value={clockFromMinute(event.dayWindow.startMinute)} onChange={(e) => update({ dayWindow: { ...event.dayWindow, startMinute: parseClock(e.target.value) } })} /></label>
          <label className="field">每天到<input type="text" inputMode="numeric" placeholder="24:00 / 26:00" value={clockFromMinute(event.dayWindow.endMinute)} onChange={(e) => update({ dayWindow: { ...event.dayWindow, endMinute: parseClock(e.target.value) } })} /></label>
          <label className="field full">時區<input value={event.timeZone} onChange={(e) => update({ timeZone: e.target.value })} /><small>使用 IANA 時區名稱，例如 Asia/Taipei。</small></label>
          <label className="field full">未標日期訊息的參考日<input type="date" value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} /><small>只有在原訊息有明確日期時才填；不確定時留白並人工校對。</small></label>
          <label className="check-field full"><input type="checkbox" checked={event.allowCrossMidnight} onChange={(e) => update({ allowCrossMidnight: e.target.checked })} />允許活動跨午夜</label>
        </div>
      </details>

      <section className="panel people-panel">
        <div className="section-head"><div><p className="eyebrow">解析結果</p><h2>校對成員與時段</h2></div><div className="section-actions"><button className="button mini outline" onClick={() => update({ participants: [...currentEvent.participants, { id: crypto.randomUUID(), name: `成員 ${currentEvent.participants.length + 1}`, required: false, availability: [] }] })}><Plus size={14} />新增成員</button></div></div>
        {event.participants.length === 0 ? <div className="empty-state"><Users size={24} /><p>解析回覆後，成員與時段會顯示在這裡。</p></div> : <div className="participant-list">{event.participants.map((person) => <article className="participant-card" key={person.id}>
          <div className="participant-heading"><label className="field name-field">姓名<input value={person.name} onChange={(e) => updateParticipant(person.id, { name: e.target.value })} /></label><label className="check-field required-check"><input type="checkbox" checked={event.requiredParticipantIds.includes(person.id)} onChange={(e) => { const required = e.target.checked; update({ participants: currentEvent.participants.map((item) => item.id === person.id ? { ...item, required } : item), requiredParticipantIds: required ? [...currentEvent.requiredParticipantIds, person.id] : currentEvent.requiredParticipantIds.filter((id) => id !== person.id) }); }} />必要出席</label><button className="icon-button danger" aria-label={`移除 ${person.name}`} onClick={() => update({ participants: event.participants.filter((item) => item.id !== person.id), requiredParticipantIds: event.requiredParticipantIds.filter((id) => id !== person.id) })}><Trash2 size={16} /></button></div>
          {person.availability.length === 0 ? <p className="muted small">尚無可計入的確定時段；可手動新增或檢查待確認內容。</p> : <ul className="interval-list">{person.availability.map((interval, index) => <li key={`${interval.source}-${index}`} className={interval.confirmed && interval.status === 'available' ? 'confirmed' : 'needs-review'}>
            <div><strong>{dateTimeLabel(interval.start, event.timeZone)} – {clockValue(interval.end, event.timeZone)}</strong><small>{interval.status === 'unavailable' ? '不方便' : interval.status === 'possible' ? '可能有空' : interval.confirmed ? '確認有空' : '待確認'} · {interval.source.replace(/^reply:[^:]+:/, '')}</small></div>
            {interval.status !== 'unavailable' && (!interval.confirmed || interval.status === 'possible') && <button className="button mini outline" onClick={() => confirmInterval(person, index)}><Check size={14} />確認採用</button>}
            <button className="icon-button danger" aria-label="刪除此時段" onClick={() => updateParticipant(person.id, { availability: person.availability.filter((_, current) => current !== index) })}><Trash2 size={15} /></button>
          </li>)}</ul>}
        </article>)}</div>}
        <form className="manual-form" onSubmit={addManualInterval}><h3>手動補上或修正時段</h3><div className="manual-grid"><label className="field">成員<select aria-label="成員" value={manualParticipant} onChange={(e) => setManualParticipant(e.target.value)}><option value="">選擇成員</option>{event.participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field">日期<input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} /></label><label className="field">開始<input type="time" value={manualStart} onChange={(e) => setManualStart(e.target.value)} /></label><label className="field">結束<input type="time" value={manualEnd} onChange={(e) => setManualEnd(e.target.value)} /></label><button className="button outline" type="submit"><Plus size={16} />新增確認時段</button></div></form>
      </section>

      <section className="results-section">
        <div className="results-heading"><div><p className="eyebrow">精確區間</p><h2>{commonHeading}</h2><p className="muted">僅計入已確認的「有空」區間；可能、有歧義或未回覆不會算作出席。</p></div><span className="result-count">{commonRequiredCount} 位共同出席者 · {commonIntervals.length} 段</span></div>
        {event.participants.length === 0 ? <div className="result-empty"><CalendarDays /><span>貼上回覆後，這裡會直接列出大家都有空的完整區間。</span></div> : commonIntervals.length === 0 ? <div className="result-empty">目前沒有已確認的共同空檔；若回覆含有模糊時段，請先到上方校對。</div> : <div className="common-interval-list">{commonIntervals.map((interval) => <article className="common-interval" key={`${interval.start}-${interval.end}`}><strong>{dateTimeLabel(interval.start, event.timeZone)}</strong><span>–</span><strong>{DateTime.fromMillis(interval.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(interval.start, { zone: event.timeZone }).toISODate() ? clockValue(interval.end, event.timeZone) : dateTimeLabel(interval.end, event.timeZone)}</strong><small>{commonAttendanceLabel}</small></article>)}</div>}
        <div className="candidate-heading"><div><h3>可安排活動時段</h3><p className="muted">依照進階設定的活動長度計算，方便直接挑選。</p></div><span className="result-count">{slots.length} 個候選</span></div>
        {event.participants.length > 0 && (topSlots.length === 0 ? <div className="result-empty">尚無符合活動長度的時段；可在進階設定調整活動長度。</div> : <div className="slot-grid">{topSlots.map((slot, index) => <article className={`slot-card ${slot.requiredPresent ? 'recommended' : ''}`} key={`${slot.start}-${slot.end}`}>
          <div className="slot-top"><span className="rank">{String(index + 1).padStart(2, '0')}</span>{event.requiredParticipantIds.length > 0 && slot.requiredPresent && <span className="best-tag">必要成員可出席</span>}</div>
          <strong className="slot-date">{dateTimeLabel(slot.start, event.timeZone)}</strong><div className="slot-time">{clockValue(slot.start, event.timeZone)} <span>–</span> {DateTime.fromMillis(slot.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(slot.start, { zone: event.timeZone }).toISODate() ? clockValue(slot.end, event.timeZone) : dateTimeLabel(slot.end, event.timeZone)}</div>
          <div className="attendance"><b>{slot.attendingIds.length}/{event.participants.length}</b><span>確定有空</span>{slot.possibleIds.length > 0 && <small>另有 {slot.possibleIds.length} 人待確認</small>}</div>
          <p className="attendee-names">{slot.attendingIds.map((id) => event.participants.find((p) => p.id === id)?.name).filter(Boolean).join('、') || '尚無確認出席者'}</p>
          <div className="slot-actions"><button className="button mini outline" onClick={() => exportIcs(slot)}>加入行事曆</button><button className="icon-button" aria-label="匯出時段圖片" onClick={() => exportImage(slot)}><Download size={16} /></button></div>
        </article>)}</div>)}
        {event.participants.length > 0 && eventDays(event).length > 0 && <div className="heatmap-wrap"><div className="heatmap-caption"><b>出席熱度</b><span>每格顯示該小時內，完整活動時段的最高確定出席人數</span></div><div className="heatmap-scroll"><table className="heatmap"><thead><tr><th>開始時間</th>{eventDays(event).map((date) => <th key={date}>{DateTime.fromISO(date, { zone: 'UTC' }).toFormat('M/d')}</th>)}</tr></thead><tbody>{heatHours.map((minute) => <tr key={minute}><th>{clockFromMinute(minute)}</th>{eventDays(event).map((date) => {
          const slot = bestSlotInHour(date, minute);
          const count = slot?.attendingIds.length ?? 0;
          const level = event.participants.length ? Math.min(4, Math.floor((count / event.participants.length) * 4)) : 0;
          return <td key={date}><span className={`heat-cell heat-${level}`} title={slot ? `${dateTimeLabel(slot.start, event.timeZone)}：${count}/${event.participants.length} 位確定有空${slot.possibleIds.length ? `，${slot.possibleIds.length} 位待確認` : ''}` : '沒有候選活動時段'}>{slot ? `${count}/${event.participants.length}` : '—'}{slot?.possibleIds.length ? <small>+{slot.possibleIds.length}?</small> : null}</span></td>;
        })}</tr>)}</tbody></table></div><div className="heatmap-legend"><span>較少</span>{[0,1,2,3,4].map((level) => <i key={level} className={`heat-cell heat-${level}`} />)}<span>較多確定出席</span></div></div>}
        <div className="export-actions"><button className="button outline" onClick={() => saveFile('有空嗎-共同空檔.txt', [`${commonHeading}`, `統計範圍：${event.startDate}～${event.endDate}`, ...commonIntervals.map((interval) => `${dateTimeLabel(interval.start, event.timeZone)} – ${DateTime.fromMillis(interval.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(interval.start, { zone: event.timeZone }).toISODate() ? clockValue(interval.end, event.timeZone) : dateTimeLabel(interval.end, event.timeZone)} (${commonAttendanceLabel})`)].join('\n'), 'text/plain;charset=utf-8')}><ClipboardCopy size={16} />匯出共同空檔</button><button className="button outline" onClick={() => saveFile('有空嗎-推薦時段.txt', buildPlainText({ title: event.title, startDate: event.startDate, endDate: event.endDate, durationMinutes: event.durationMinutes, timeZone: event.timeZone, participants: event.participants, includeNames: true, slots }), 'text/plain;charset=utf-8')}><ClipboardCopy size={16} />匯出候選時段</button><button className="button outline" onClick={() => saveFile('有空嗎-推薦時段.csv', buildCsv(slots, event.participants, event.timeZone), 'text/csv;charset=utf-8')}><Download size={16} />匯出候選 CSV</button><button className="button outline" onClick={() => saveFile('有空嗎-本機備份.json', createBackup(events), 'application/json')}><Download size={16} />下載備份</button><label className="button outline upload-label"><FileUp size={16} />還原備份<input type="file" accept="application/json,.json" onChange={(e) => void restoreBackup(e.target.files?.[0])} /></label></div>
      </section>
    </div>
    {reviewIssues.length > 0 && <section className="review-panel panel"><div className="section-head"><div><p className="eyebrow">人工校對</p><h2>需要確認 · {reviewIssues.length} 個解析提醒</h2></div><button className="icon-button" aria-label="清除提醒" onClick={() => setReviewIssues([])}>×</button></div><ul>{reviewIssues.map((issue, index) => <li key={`${issue.code}-${index}`}><b>{issue.message}</b><small>原文：{issue.source}</small></li>)}</ul></section>}
    <footer className="page-footer"><span>{notice}</span><span>離線可用 · 不需帳號 · 不上傳回覆 <button className="text-button clear-data" onClick={async () => { if (!window.confirm('清除這部裝置儲存的所有活動、回覆及校對結果？此動作無法復原。')) return; await clearAllEvents(); setEvents([]); setEvent(null); setHasCleared(true); setNotice('本機活動資料已清除。'); }}>清除本機資料</button></span></footer>
    <span className="sr-only">已解析 {totalMessages} 則訊息</span>
  </main>;
}

function clockFromMinute(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
function parseClock(value: string) { const [hour = 0, minute = 0] = value.split(':').map(Number); return hour * 60 + minute; }

export default App;
