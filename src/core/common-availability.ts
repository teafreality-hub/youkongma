import type { ParticipantRecord } from './models';
import type { MatchingWindow, ParticipantSchedule, TimeInterval } from './types';
import { clipIntervals, intersectIntervals, mergeIntervals, subtractIntervals } from './intervals';

export function findCommonAvailability(participants: ParticipantRecord[], requiredParticipantIds: string[] = []): TimeInterval[] {
  const required = requiredParticipantIds.length
    ? participants.filter((person) => requiredParticipantIds.includes(person.id))
    : participants;
  if (requiredParticipantIds.some((id) => !participants.some((person) => person.id === id))) return [];
  if (!required.length) return [];

  return required.reduce<TimeInterval[]>((common, person, index) => {
    const available = mergeIntervals(person.availability
      .filter((interval) => interval.status === 'available' && interval.confirmed)
      .map(({ start, end }) => ({ start, end })));
    const unavailable = person.availability
      .filter((interval) => interval.status !== 'available' || !interval.confirmed)
      .map(({ start, end }) => ({ start, end }));
    const definite = subtractIntervals(available, unavailable);
    return index === 0 ? definite : intersectIntervals(common, definite);
  }, []);
}

export type FindMatchingWindowsConstraints = {
  window: TimeInterval;
  durationMs: number;
  requiredParticipantIds: string[];
};

/** Return exact common intervals that can hold the full event and their inclusive legal start bounds. */
export function findMatchingWindows(
  participants: ParticipantSchedule[],
  constraints: FindMatchingWindowsConstraints
): MatchingWindow[] {
  const { window, durationMs, requiredParticipantIds } = constraints;
  if (!Number.isFinite(durationMs) || durationMs <= 0 || window.end <= window.start) return [];
  if (requiredParticipantIds.some((id) => !participants.some((person) => person.id === id))) return [];
  const required = requiredParticipantIds.length
    ? participants.filter((person) => requiredParticipantIds.includes(person.id))
    : participants;
  if (!required.length) return [];

  let common: TimeInterval[] | undefined;
  for (const participant of required) {
    if (participant.maxDurationMinutes !== undefined && durationMs > participant.maxDurationMinutes * 60_000) return [];
    const available = participant.availability
      .filter((interval) => interval.status === 'available' && interval.confirmed
        && (interval.maxDurationMinutes === undefined || durationMs <= interval.maxDurationMinutes * 60_000))
      .map(({ start, end }) => ({ start, end }));
    const blocked = participant.availability
      .filter((interval) => interval.status !== 'available' || !interval.confirmed
        || (interval.maxDurationMinutes !== undefined && durationMs > interval.maxDurationMinutes * 60_000))
      .map(({ start, end }) => ({ start, end }));
    const definite = clipIntervals(subtractIntervals(available, blocked), window);
    common = common === undefined ? definite : intersectIntervals(common, definite);
    if (!common.length) return [];
  }

  return (common ?? [])
    .filter((interval) => interval.end - interval.start >= durationMs)
    .map((interval) => ({
      ...interval,
      legalStartBounds: { earliest: interval.start, latest: interval.end - durationMs },
      participantIds: required.map((participant) => participant.id)
    }));
}
