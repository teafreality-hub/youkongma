import type { ParticipantRecord } from './models';
import type { TimeInterval } from './types';
import { intersectIntervals, mergeIntervals, subtractIntervals } from './intervals';

export function findCommonAvailability(participants: ParticipantRecord[], requiredParticipantIds: string[] = []): TimeInterval[] {
  const required = requiredParticipantIds.length
    ? participants.filter((person) => requiredParticipantIds.includes(person.id))
    : participants;
  if (!required.length) return [];

  return required.reduce<TimeInterval[]>((common, person, index) => {
    const available = mergeIntervals(person.availability
      .filter((interval) => interval.status === 'available' && interval.confirmed)
      .map(({ start, end }) => ({ start, end })));
    const unavailable = person.availability
      .filter((interval) => interval.status === 'unavailable')
      .map(({ start, end }) => ({ start, end }));
    const definite = subtractIntervals(available, unavailable);
    return index === 0 ? definite : intersectIntervals(common, definite);
  }, []);
}
