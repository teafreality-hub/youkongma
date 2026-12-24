import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { ingestMemberReplies } from '../src/core/ingest';
import { analyzeMemberClause, memberClauses, pendingMemberBlocks, restoreMembers } from '../src/core/member-input';
import { splitTranscript } from '../src/core/member-grammar.mjs';
import { findMatchingWindows } from '../src/core/common-availability';
import { EventSchema, type EventRecord } from '../src/core/models';

const event: EventRecord = {
  id: 'event', title: '聚會', startDate: '2026-12-25', endDate: '2026-12-31',
  timeZone: 'Asia/Taipei', durationMinutes: 120, stepMinutes: 15,
  dayWindow: { startMinute: 0, endMinute: 1440 }, allowCrossMidnight: false,
  requiredParticipantIds: [], participants: [], messages: [], createdAt: 1, updatedAt: 1
};
const members = [
  { id: 'a', name: '甲', text: '25號 下午到晚上\n27號下午到晚上\n28 29 30晚' },
  { id: 'b', name: '乙', text: '25號 20：00以後\n26號 18：00以前\n27號 20：00後\n28號 18：00前\n29號 都可\n30號 都可\n31號 20：00前' },
  { id: 'c', name: '丙', text: '26、28、29、30、31晚上都可' },
  { id: 'd', name: '丁', text: '27、28不行 其他都可以' }
];

describe('individual member replies', () => {
  it('keeps continuation lines with their speaker and never treats a clock as a name', () => {
    const parsed = splitTranscript('統計範圍 12/25~12/31\n甲：25號 下午到晚上\n27號下午到晚上\n乙：25號 20：00以後');
    expect(parsed.people).toEqual([
      { name: '甲', text: '25號 下午到晚上\n27號下午到晚上' },
      { name: '乙', text: '25號 20:00以後' }
    ]);
    expect(parsed.unassigned).toEqual([]);
    expect(memberClauses('27、28不行\n其他都可以')).toEqual(['27、28不行 其他都可以']);
  });

  it('parses the supplied four people without creating false speakers', () => {
    const result = ingestMemberReplies(event, members);
    expect(result.participants.map((person) => person.name)).toEqual(members.map((person) => person.name));
    expect(result.unresolvedQuestions.map((question) => question.participantName)).toEqual(['甲', '甲', '甲', '丙']);
    expect(result.participants.find((person) => person.id === 'b')?.availability).toHaveLength(7);
    const tea = result.participants.find((person) => person.id === 'd')!;
    expect(tea.availability.filter((interval) => interval.status === 'available')).toHaveLength(5);
    expect(tea.availability.filter((interval) => interval.status === 'unavailable')).toHaveLength(2);
    expect(result.unresolvedQuestions[0]).toMatchObject({ status: 'available', code: 'daypart-review', dateScope: ['2026-12-25'] });
    const current = { ...event, ...result, analysisInputMode: 'members' as const };
    expect(findMatchingWindows(result.participants, {
      window: { start: DateTime.fromISO('2026-12-29', { zone: event.timeZone }).toMillis(), end: DateTime.fromISO('2026-12-30', { zone: event.timeZone }).toMillis() },
      durationMs: 120 * 60_000, requiredParticipantIds: []
    })).toEqual([]);
    expect(pendingMemberBlocks(current, 'a')).toEqual([]);
  });

  it('blocks unresolved negative and unknown statements until corrected', () => {
    const result = ingestMemberReplies(event, [{ id: 'a', name: '小林', text: '29號 都可\n29號 晚上不行' }]);
    const blocks = pendingMemberBlocks({ ...event, ...result }, 'a');
    expect(blocks).toHaveLength(1);
    expect(result.unresolvedQuestions[0]?.status).toBe('unavailable');
    const unknown = ingestMemberReplies(event, [{ id: 'a', name: '小林', text: '29號 都可\n到時再看看' }]);
    expect(pendingMemberBlocks({ ...event, ...unknown }, 'a')).toHaveLength(1);
  });

  it('requires clarification for ambiguous day numbers and does not guess tentative intent', () => {
    const context = { ...event, startDate: '2026-12-01', endDate: '2027-01-31' };
    expect(analyzeMemberClause('25號 都可', context).intervals).toEqual([]);
    expect(analyzeMemberClause('12/25 可能有空', context).intervals).toEqual([]);
  });

  it('round-trips drafts and migrates legacy transcripts without treating times as names', () => {
    const saved = EventSchema.parse({ ...event, memberInputs: members });
    expect(restoreMembers(saved)).toEqual(members);
    expect(restoreMembers({ ...event, analysisInput: '甲：25號 下午\n27號 晚上' })[0]).toMatchObject({
      name: '甲', text: '25號 下午\n27號 晚上'
    });
  });
});
