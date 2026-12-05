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
        setNotice('日期範圍或時區設定無效，請修正後再儲存。');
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

  if (!event && hasCleared) return <main className="page-shell cleared-page"><section className="panel"><p className="eyebrow">本機資料</p><h1>統計資料已清除</h1><p className="muted">這部裝置上的統計內容、貼上文字和校對結果都已移除。</p><button className="button primary" onClick={async () => { const created = newEvent(); await saveEvent(created); setEvents([created]); setEvent(created); setReferenceDate(''); setManualDate(created.startDate); setHasCleared(false); }}><Plus size={17} />開始新統計</button></section></main>;
  if (!event) return <main className="loading">正在開啟空檔統計…</main>;
  const currentEvent = event;

  const update = (partial: Partial<EventRecord>) => setEvent((current) => current ? { ...current, ...partial, updatedAt: Date.now() } : current);
  const updateParticipant = (id: string, patch: Partial<ParticipantRecord>) => update({ participants: currentEvent.participants.map((person) => person.id === id ? { ...person, ...patch } : person) });
  const totalMessages = event.messages.length;
  const commonRequiredCount = event.requiredParticipantIds.length || event.participants.length;
  const commonHeading = commonRequiredCount === event.participants.length ? '全員共同空檔' : '納入成員共同空檔';
  const commonAttendanceLabel = commonRequiredCount === event.participants.length
    ? `${commonRequiredCount}/${event.participants.length} 位成員已確認有空`
    : `${commonRequiredCount} 位納入成員已確認有空`;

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
    setNotice(`已整理 ${result.messages.length} 則回覆；所有成員預設納入共同空檔計算，請先校對待確認內容。`);
  }

  function addManualInterval(e: FormEvent) {
    e.preventDefault();
    const base = currentEvent;
    const participant = base.participants.find((person) => person.id === manualParticipant);
    const start = setTimeOnDate(manualDate, manualStart, base.timeZone);
    const end = setTimeOnDate(manualDate, manualEnd, base.timeZone);
    if (!participant || start === null || end === null || end <= start || manualDate < base.startDate || manualDate > base.endDate) {
      setNotice('手動時段無效，請檢查日期與起訖時間。'); return;
    }
    updateParticipant(participant.id, { availability: [...participant.availability, { start, end, status: 'available', confirmed: true, source: '人工新增' }] });
    setNotice(`已為 ${participant.name} 新增確認有空的時段。`);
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
      setNotice(`CSV 已匯入 ${parsed.rows.length} 筆空檔時段。`);
    });
  }

  async function restoreBackup(file?: File) {
    if (!file) return;
    const base = currentEvent;
    try {
      const backup = parseBackup(await file.text());
      for (const saved of backup.events) await saveEvent(saved);
      const found = await listEvents(); setEvents(found); setEvent(found[0] ?? base);
      setNotice(`已還原 ${backup.events.length} 份統計。`);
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
    context.fillText(names || '尚無成員確認有空', 72, 440);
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
      <a className="brand" href="#top" aria-label="有空嗎首頁"><span className="brand-mark">空</span><span><b>有空嗎</b><small>貼上空檔，找共同時間</small></span></a>
      <div className="top-actions">
        <span className="local-note"><span className="status-dot" />本機保存</span>
        <button className="button quiet" onClick={() => { setShowHistory(!showHistory); void listEvents().then(setEvents); }}><CalendarDays size={17} />統計紀錄</button>
        <button className="button primary" onClick={async () => { const created = newEvent(); await saveEvent(created); const found = await listEvents(); setEvents(found); setEvent(created); setReferenceDate(''); setManualDate(created.startDate); setReviewIssues([]); setTranscript(''); }}><Plus size={17} />新增統計</button>
      </div>
    </header>
    {showHistory && <section className="history panel"><div className="section-head"><div><p className="eyebrow">本機統計</p><h2>統計紀錄</h2></div><button className="icon-button" aria-label="關閉統計紀錄" onClick={() => setShowHistory(false)}>×</button></div>{events.map((saved) => <div className="history-row" key={saved.id}><button className="text-button" onClick={() => { setEvent(saved); setReferenceDate(''); setManualDate(saved.startDate); setTranscript(''); setReviewIssues([]); setShowHistory(false); }}>{saved.title}<small>{saved.startDate} – {saved.endDate}</small></button><button className="icon-button danger" aria-label={`刪除 ${saved.title}`} onClick={async () => { await deleteEvent(saved.id); const found = await listEvents(); setEvents(found); if (saved.id === event.id) setEvent(found[0] ?? newEvent()); }}> <Trash2 size={16} /></button></div>)}</section>}
    <section className="hero" id="top"><div><p className="eyebrow">多人空檔統計</p><h1><span className="sr-only">有空嗎 </span>貼上大家的空檔，<br className="desktop-break" />找出共同時段。</h1><p className="hero-copy">貼上聊天回覆或表格文字；日期範圍會從內容辨識。模糊時段先校對，再計入共同結果。</p></div><div className="hero-card"><div className="hero-card-top"><span className="calendar-icon"><CalendarDays size={20} /></span><span>統計日期</span></div><strong>{event.participants.length ? <>{event.startDate} <i>→</i> {event.endDate}</> : '從貼上的內容辨識'}</strong><span className="hero-card-bottom">資料只存於這部裝置</span></div></section>
    <div className="layout">
      <section className="panel replies-panel">
        <div className="section-head"><div><p className="eyebrow">直接開始</p><h2>貼上大家的空檔</h2></div></div>
        <p className="muted">可直接貼上群組聊天紀錄；日期範圍可寫在第一行，也可由回覆中的明確日期推算。</p>
        <aside className="quick-instructions" aria-labelledby="quick-instructions-title">
          <h3 id="quick-instructions-title">使用方式</h3>
          <ol>
            <li><b>貼上每人空檔</b><span>每人一行寫姓名和日期時段，例如：小林：12/21 下午2點到5點有空。</span></li>
            <li><b>標明日期範圍</b><span>第一行可寫「統計範圍：12/21～12/31」；省略時，請在回覆中寫明日期。</span></li>
            <li><b>查看共同時段</b><span>按下「找出共同空檔」；模糊或有歧義的內容先校對，確認後才會計入。</span></li>
          </ol>
        </aside>
        <label className="field">大家的空檔回覆<textarea aria-label="大家的空檔回覆" rows={7} placeholder={'統計範圍：12/21～12/31\n小林：12/21 下午2點到5點有空\n阿明：12/21 下午3點到6點可以'} value={transcript} onChange={(e) => setTranscript(e.target.value)} /></label>
        <div className="quick-actions"><button className="button primary parse-button" onClick={parseReplies}><CalendarDays size={17} />找出共同空檔</button><div className="import-row"><div className="upload-buttons"><label className="button outline upload-label"><FileUp size={16} />匯入文字檔<input type="file" accept=".txt,text/plain" onChange={(e) => { const file = e.target.files?.[0]; if (file) void file.text().then(setTranscript); }} /></label><label className="button outline upload-label"><FileUp size={16} />匯入 CSV/TSV<input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" onChange={(e) => importCsv(e.target.files?.[0])} /></label></div><span>也可匯入聊天紀錄或空檔表格</span></div></div>
      </section>

      <details className="panel setup-panel advanced-settings">
        <summary className="advanced-summary">進階設定（選填）：日期範圍與候選時段條件</summary>
        <div className="field-grid">
          <label className="field full">統計名稱<input aria-label="統計名稱" value={event.title} onChange={(e) => update({ title: e.target.value })} /></label>
          <label className="field">統計開始日期<input type="date" aria-label="統計開始日期" value={event.startDate} onChange={(e) => { update({ startDate: e.target.value }); setManualDate(e.target.value); }} /></label>
          <label className="field">統計結束日期<input type="date" aria-label="統計結束日期" value={event.endDate} onChange={(e) => update({ endDate: e.target.value })} /></label>
          <label className="field">候選時段長度（分鐘）<input type="number" min="5" max="1440" step="5" value={event.durationMinutes} onChange={(e) => update({ durationMinutes: Number(e.target.value) })} /></label>
          <label className="field">候選時段間隔（分鐘）<input type="number" min="5" max="1440" step="5" value={event.stepMinutes} onChange={(e) => update({ stepMinutes: Number(e.target.value) })} /></label>
          <label className="field">每日搜尋起始時間<input type="time" value={clockFromMinute(event.dayWindow.startMinute)} onChange={(e) => update({ dayWindow: { ...event.dayWindow, startMinute: parseClock(e.target.value) } })} /></label>
          <label className="field">每日搜尋結束時間<input type="text" inputMode="numeric" placeholder="24:00 / 26:00" value={clockFromMinute(event.dayWindow.endMinute)} onChange={(e) => update({ dayWindow: { ...event.dayWindow, endMinute: parseClock(e.target.value) } })} /></label>
          <label className="field full">顯示時區<input aria-label="顯示時區" value={event.timeZone} onChange={(e) => update({ timeZone: e.target.value })} /><small>使用 IANA 時區名稱，例如 Asia/Taipei。</small></label>
          <label className="field full">相對日期的參考日<input type="date" value={referenceDate} onChange={(e) => setReferenceDate(e.target.value)} /><small>若回覆使用「明天」或「下週」等說法，可填入該則訊息的日期；不確定時留白並人工校對。</small></label>
          <label className="check-field full"><input type="checkbox" checked={event.allowCrossMidnight} onChange={(e) => update({ allowCrossMidnight: e.target.checked })} />允許候選時段跨午夜</label>
        </div>
      </details>

      <section className="panel people-panel">
        <div className="section-head"><div><p className="eyebrow">整理結果</p><h2>校對成員空檔</h2></div><div className="section-actions"><button className="button mini outline" onClick={() => update({ participants: [...currentEvent.participants, { id: crypto.randomUUID(), name: `成員 ${currentEvent.participants.length + 1}`, required: false, availability: [] }] })}><Plus size={14} />新增成員</button></div></div>
        {event.participants.length === 0 ? <div className="empty-state"><Users size={24} /><p>貼上並計算後，辨識出的成員與空檔會列在這裡。</p></div> : <div className="participant-list">{event.participants.map((person) => <article className="participant-card" key={person.id}>
          <div className="participant-heading"><label className="field name-field">姓名<input value={person.name} onChange={(e) => updateParticipant(person.id, { name: e.target.value })} /></label><label className="check-field required-check"><input type="checkbox" checked={event.requiredParticipantIds.includes(person.id)} onChange={(e) => { const required = e.target.checked; update({ participants: currentEvent.participants.map((item) => item.id === person.id ? { ...item, required } : item), requiredParticipantIds: required ? [...currentEvent.requiredParticipantIds, person.id] : currentEvent.requiredParticipantIds.filter((id) => id !== person.id) }); }} />計入共同空檔</label><button className="icon-button danger" aria-label={`移除 ${person.name}`} onClick={() => update({ participants: event.participants.filter((item) => item.id !== person.id), requiredParticipantIds: event.requiredParticipantIds.filter((id) => id !== person.id) })}><Trash2 size={16} /></button></div>
          {person.availability.length === 0 ? <p className="muted small">沒有已確認有空的時段；可手動補上，或先檢查待確認內容。</p> : <ul className="interval-list">{person.availability.map((interval, index) => <li key={`${interval.source}-${index}`} className={interval.confirmed && interval.status === 'available' ? 'confirmed' : 'needs-review'}>
            <div><strong>{dateTimeLabel(interval.start, event.timeZone)} – {clockValue(interval.end, event.timeZone)}</strong><small>{interval.status === 'unavailable' ? '不方便' : interval.status === 'possible' ? '可能有空' : interval.confirmed ? '確認有空' : '待確認'} · {interval.source.replace(/^reply:[^:]+:/, '')}</small></div>
            {interval.status !== 'unavailable' && (!interval.confirmed || interval.status === 'possible') && <button className="button mini outline" onClick={() => confirmInterval(person, index)}><Check size={14} />確認為有空</button>}
            <button className="icon-button danger" aria-label="刪除此時段" onClick={() => updateParticipant(person.id, { availability: person.availability.filter((_, current) => current !== index) })}><Trash2 size={15} /></button>
          </li>)}</ul>}
        </article>)}</div>}
        <form className="manual-form" onSubmit={addManualInterval}><h3>手動補上或修正空檔</h3><div className="manual-grid"><label className="field">成員<select aria-label="成員" value={manualParticipant} onChange={(e) => setManualParticipant(e.target.value)}><option value="">選擇成員</option>{event.participants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label className="field">日期<input type="date" value={manualDate} onChange={(e) => setManualDate(e.target.value)} /></label><label className="field">開始<input type="time" value={manualStart} onChange={(e) => setManualStart(e.target.value)} /></label><label className="field">結束<input type="time" value={manualEnd} onChange={(e) => setManualEnd(e.target.value)} /></label><button className="button outline" type="submit"><Plus size={16} />新增確認有空時段</button></div></form>
      </section>

      <section className="results-section">
        <div className="results-heading"><div><p className="eyebrow">精確重疊區間</p><h2>{commonHeading}</h2><p className="muted">只計入已確認有空的時段；「可能」、模糊內容或未回覆不會算成有空。</p></div><span className="result-count">{event.participants.length ? `${commonRequiredCount} 位納入成員 · ${commonIntervals.length} 段共同空檔` : '等待貼上空檔'}</span></div>
        {event.participants.length === 0 ? <div className="result-empty"><CalendarDays /><span>貼上並校對大家的空檔後，這裡會列出所有納入計算的成員都確認有空的完整時段。</span></div> : commonIntervals.length === 0 ? <div className="result-empty">目前找不到所有納入計算的成員都已確認有空的時段。請先校對待確認內容，再檢查統計日期範圍。</div> : <div className="common-interval-list">{commonIntervals.map((interval) => <article className="common-interval" key={`${interval.start}-${interval.end}`}><strong>{dateTimeLabel(interval.start, event.timeZone)}</strong><span>–</span><strong>{DateTime.fromMillis(interval.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(interval.start, { zone: event.timeZone }).toISODate() ? clockValue(interval.end, event.timeZone) : dateTimeLabel(interval.end, event.timeZone)}</strong><small>{commonAttendanceLabel}</small></article>)}</div>}
        <div className="candidate-heading"><div><h3>符合指定長度的候選時段</h3><p className="muted">{event.participants.length ? '依進階設定的時段長度與每日範圍，整理出可安排的候選時間。' : '貼上空檔後，可依進階設定的時長整理出可安排的候選時間。'}</p></div><span className="result-count">{event.participants.length ? `${slots.length} 個候選時段` : '貼上回覆後計算'}</span></div>
        {event.participants.length > 0 && (topSlots.length === 0 ? <div className="result-empty">目前沒有符合指定長度的候選時段；可在進階設定調整時長或每日搜尋範圍。</div> : <div className="slot-grid">{topSlots.map((slot, index) => <article className={`slot-card ${slot.requiredPresent ? 'recommended' : ''}`} key={`${slot.start}-${slot.end}`}>
          <div className="slot-top"><span className="rank">{String(index + 1).padStart(2, '0')}</span>{event.requiredParticipantIds.length > 0 && slot.requiredPresent && <span className="best-tag">所有納入成員都有空</span>}</div>
          <strong className="slot-date">{dateTimeLabel(slot.start, event.timeZone)}</strong><div className="slot-time">{clockValue(slot.start, event.timeZone)} <span>–</span> {DateTime.fromMillis(slot.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(slot.start, { zone: event.timeZone }).toISODate() ? clockValue(slot.end, event.timeZone) : dateTimeLabel(slot.end, event.timeZone)}</div>
          <div className="attendance"><b>{slot.attendingIds.length}/{event.participants.length}</b><span>確定有空</span>{slot.possibleIds.length > 0 && <small>另有 {slot.possibleIds.length} 人待確認</small>}</div>
          <p className="attendee-names">{slot.attendingIds.map((id) => event.participants.find((p) => p.id === id)?.name).filter(Boolean).join('、') || '尚無成員確認有空'}</p>
          <div className="slot-actions"><button className="button mini outline" onClick={() => exportIcs(slot)}>加入行事曆</button><button className="icon-button" aria-label="匯出時段圖片" onClick={() => exportImage(slot)}><Download size={16} /></button></div>
        </article>)}</div>)}
        {event.participants.length > 0 && eventDays(event).length > 0 && <div className="heatmap-wrap"><div className="heatmap-caption"><b>有空人數分布</b><span>每格顯示該小時內，符合指定長度的時段中最多有幾位成員確認有空</span></div><div className="heatmap-scroll"><table className="heatmap"><thead><tr><th>開始時間</th>{eventDays(event).map((date) => <th key={date}>{DateTime.fromISO(date, { zone: 'UTC' }).toFormat('M/d')}</th>)}</tr></thead><tbody>{heatHours.map((minute) => <tr key={minute}><th>{clockFromMinute(minute)}</th>{eventDays(event).map((date) => {
          const slot = bestSlotInHour(date, minute);
          const count = slot?.attendingIds.length ?? 0;
          const level = event.participants.length ? Math.min(4, Math.floor((count / event.participants.length) * 4)) : 0;
          return <td key={date}><span className={`heat-cell heat-${level}`} title={slot ? `${dateTimeLabel(slot.start, event.timeZone)}：${count}/${event.participants.length} 位成員確認有空${slot.possibleIds.length ? `，${slot.possibleIds.length} 位待確認` : ''}` : '沒有符合指定長度的時段'}>{slot ? `${count}/${event.participants.length}` : '—'}{slot?.possibleIds.length ? <small>+{slot.possibleIds.length}?</small> : null}</span></td>;
        })}</tr>)}</tbody></table></div><div className="heatmap-legend"><span>人數較少</span>{[0,1,2,3,4].map((level) => <i key={level} className={`heat-cell heat-${level}`} />)}<span>已確認有空的人數較多</span></div></div>}
        <div className="export-actions"><button className="button outline" onClick={() => saveFile('有空嗎-共同空檔.txt', [`${commonHeading}`, `統計範圍：${event.startDate}～${event.endDate}`, ...commonIntervals.map((interval) => `${dateTimeLabel(interval.start, event.timeZone)} – ${DateTime.fromMillis(interval.end, { zone: event.timeZone }).toISODate() === DateTime.fromMillis(interval.start, { zone: event.timeZone }).toISODate() ? clockValue(interval.end, event.timeZone) : dateTimeLabel(interval.end, event.timeZone)} (${commonAttendanceLabel})`)].join('\n'), 'text/plain;charset=utf-8')}><ClipboardCopy size={16} />匯出共同空檔文字</button><button className="button outline" onClick={() => saveFile('有空嗎-推薦時段.txt', buildPlainText({ title: event.title, startDate: event.startDate, endDate: event.endDate, durationMinutes: event.durationMinutes, timeZone: event.timeZone, participants: event.participants, includeNames: true, slots }), 'text/plain;charset=utf-8')}><ClipboardCopy size={16} />匯出候選時段文字</button><button className="button outline" onClick={() => saveFile('有空嗎-推薦時段.csv', buildCsv(slots, event.participants, event.timeZone), 'text/csv;charset=utf-8')}><Download size={16} />匯出候選 CSV</button><button className="button outline" onClick={() => saveFile('有空嗎-本機備份.json', createBackup(events), 'application/json')}><Download size={16} />下載統計備份</button><label className="button outline upload-label"><FileUp size={16} />還原統計備份<input type="file" accept="application/json,.json" onChange={(e) => void restoreBackup(e.target.files?.[0])} /></label></div>
      </section>
    </div>
    {reviewIssues.length > 0 && <section className="review-panel panel"><div className="section-head"><div><p className="eyebrow">人工校對</p><h2>待確認內容 · {reviewIssues.length} 則</h2></div><button className="icon-button" aria-label="清除校對提醒" onClick={() => setReviewIssues([])}>×</button></div><ul>{reviewIssues.map((issue, index) => <li key={`${issue.code}-${index}`}><b>{issue.message}</b><small>原文：{issue.source}</small></li>)}</ul></section>}
    <footer className="page-footer"><span>{notice}</span><span>離線可用 · 免登入 · 回覆不會上傳 <button className="text-button clear-data" onClick={async () => { if (!window.confirm('確定清除此裝置儲存的所有統計、貼上文字和校對結果？此動作無法復原。')) return; await clearAllEvents(); setEvents([]); setEvent(null); setHasCleared(true); setNotice('本機統計資料已清除。'); }}>清除本機資料</button></span><span className="creator-signature"><span>茶茶茶Bass</span><a className="creator-social-link" href="https://space.bilibili.com/324972877" target="_blank" rel="noopener noreferrer" aria-label="茶茶茶Bass 的 Bilibili 主頁" title="Bilibili"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5 10.5 7M16 4.5 13.5 7M6 8h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z" fill="currentColor"/><path d="M9 12v3m6-3v3" stroke="white" strokeWidth="1.7" strokeLinecap="round"/></svg></a><a className="creator-social-link" href="https://www.youtube.com/@TeaaaBass" target="_blank" rel="noopener noreferrer" aria-label="茶茶茶Bass 的 YouTube 主頁" title="YouTube"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.6 3.6 12 3.6 12 3.6s-7.6 0-9.4.5A3 3 0 0 0 .5 6.2C0 8 0 12 0 12s0 4 .5 5.8a3 3 0 0 0 2.1 2.1c1.8.5 9.4.5 9.4.5s7.6 0 9.4-.5a3 3 0 0 0 2.1-2.1c.5-1.8.5-5.8.5-5.8s0-4-.5-5.8Z" fill="currentColor"/><path d="m9.6 15.5 6.3-3.5-6.3-3.5v7Z" fill="white"/></svg></a></span></footer>
    <span className="sr-only">已整理 {totalMessages} 則訊息</span>
  </main>;
}

function clockFromMinute(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
function parseClock(value: string) { const [hour = 0, minute = 0] = value.split(':').map(Number); return hour * 60 + minute; }

export default App;
