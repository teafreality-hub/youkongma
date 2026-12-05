import { mergeIntervals } from './intervals';
import type { AvailabilityInterval, CandidateSlot, ParticipantSchedule, TimeInterval } from './types';

export type FindCandidateSlotsInput = {
  participants: ParticipantSchedule[];
  window: TimeInterval;
  durationMs: number;
  stepMs: number;
  requiredParticipantIds: string[];
};

function covers(intervals: TimeInterval[], start: number, end: number): boolean {
  return mergeIntervals(intervals).some((interval) => interval.start <= start && interval.end >= end);
}

function overlaps(interval: TimeInterval, start: number, end: number): boolean {
  return interval.start < end && interval.end > start;
}

function hasStatus(intervals: AvailabilityInterval[], status: AvailabilityInterval['status'], start: number, end: number): boolean {
  return intervals.some((interval) => interval.status === status && interval.confirmed && overlaps(interval, start, end));
}

export function findCandidateSlots(input: FindCandidateSlotsInput): CandidateSlot[] {
  const { participants, window, durationMs, stepMs, requiredParticipantIds } = input;
  if (!Number.isFinite(durationMs) || !Number.isFinite(stepMs) || durationMs <= 0 || stepMs <= 0 || window.end <= window.start) return [];

  const required = new Set(requiredParticipantIds);
  const slots: CandidateSlot[] = [];
  const starts = new Set<number>();
  for (let start = window.start; start + durationMs <= window.end; start += stepMs) starts.add(start);
  for (const participant of participants) {
    for (const interval of participant.availability) {
      for (const start of [interval.start, interval.end - durationMs]) {
        if (start >= window.start && start + durationMs <= window.end) starts.add(start);
      }
    }
  }
  for (const start of [...starts].sort((left, right) => left - right)) {
    const end = start + durationMs;
    const attendingIds: string[] = [];
    const possibleIds: string[] = [];
    const unavailableIds: string[] = [];
    const unknownIds: string[] = [];
    let preferenceScore = 0;

    for (const participant of participants) {
      const withinPersonalLimit = participant.maxDurationMinutes === undefined || durationMs <= participant.maxDurationMinutes * 60_000;
      const definite = withinPersonalLimit ? participant.availability.filter((interval) => interval.status === 'available' && interval.confirmed
        && (interval.maxDurationMinutes === undefined || durationMs <= interval.maxDurationMinutes * 60_000)) : [];
      const busy = participant.availability.filter((interval) => interval.status === 'unavailable'
        || (interval.status === 'available' && interval.maxDurationMinutes !== undefined && durationMs > interval.maxDurationMinutes * 60_000));
      const possible = participant.availability.filter((interval) => interval.status === 'possible');
      const uncertain = participant.availability.filter((interval) => interval.status === 'possible' || (interval.status === 'available' && !interval.confirmed));
      const blocked = busy.some((interval) => overlaps(interval, start, end)) || uncertain.some((interval) => overlaps(interval, start, end));
      const definitelyFree = covers(definite, start, end) && !blocked;
      if (definitelyFree) {
        attendingIds.push(participant.id);
        preferenceScore += definite
          .filter((interval) => interval.start <= start && interval.end >= end)
          .reduce((score, interval) => score + (interval.preference ?? 0), 0);
      } else if (busy.some((interval) => overlaps(interval, start, end))) {
        unavailableIds.push(participant.id);
      } else if (covers(possible, start, end) || uncertain.some((interval) => overlaps(interval, start, end))) {
        possibleIds.push(participant.id);
      } else {
        unknownIds.push(participant.id);
      }
    }

    slots.push({
      start,
      end,
      attendingIds,
      possibleIds,
      unavailableIds,
      unknownIds,
      requiredPresent: [...required].every((id) => attendingIds.includes(id)),
      attendanceRatio: participants.length ? attendingIds.length / participants.length : 0,
      preferenceScore
    });
  }

  return slots.sort((left, right) =>
    Number(right.requiredPresent) - Number(left.requiredPresent) ||
    right.attendingIds.length - left.attendingIds.length ||
    right.preferenceScore - left.preferenceScore ||
    left.start - right.start
  );
}
