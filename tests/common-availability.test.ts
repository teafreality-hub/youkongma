import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { findCommonAvailability, findMatchingWindows } from '../src/core/common-availability';
import type { ParticipantSchedule } from '../src/core/types';

describe('exact confirmed common availability', () => {
  it('intersects every required participant and cuts out confirmed unavailable time', () => {
    const common = findCommonAvailability([
      { id: 'a', name: 'A', required: true, availability: [
        { start: 10, end: 40, status: 'available', confirmed: true, source: 'reply' },
        { start: 20, end: 25, status: 'unavailable', confirmed: true, source: 'reply' }
      ] },
      { id: 'b', name: 'B', required: true, availability: [
        { start: 15, end: 35, status: 'available', confirmed: true, source: 'reply' }
      ] }
    ], ['a', 'b']);

    expect(common).toEqual([{ start: 15, end: 20 }, { start: 25, end: 35 }]);
  });

  it('does not count possible or unconfirmed intervals', () => {
    const common = findCommonAvailability([
      { id: 'a', name: 'A', required: true, availability: [{ start: 10, end: 30, status: 'available', confirmed: true, source: 'reply' }] },
      { id: 'b', name: 'B', required: true, availability: [
        { start: 10, end: 20, status: 'possible', confirmed: false, source: 'reply' },
        { start: 20, end: 30, status: 'available', confirmed: false, source: 'reply' }
      ] }
    ], ['a', 'b']);

    expect(common).toEqual([]);
  });

  it('does not claim an interval as definite when an unconfirmed busy interval overlaps it', () => {
    const common = findCommonAvailability([
      { id: 'a', name: 'A', required: true, availability: [
        { start: 10, end: 30, status: 'available', confirmed: true, source: 'reply' },
        { start: 20, end: 25, status: 'unavailable', confirmed: false, source: 'needs review' }
      ] }
    ], ['a']);

    expect(common).toEqual([{ start: 10, end: 20 }, { start: 25, end: 30 }]);
  });
});

describe('duration-qualified full attendance windows', () => {
  const hour = 60 * 60 * 1000;
  const person = (id: string, start: number, end: number, maxDurationMinutes?: number, extra = {}) => ({
    id, name: id, required: true,
    ...(maxDurationMinutes === undefined ? {} : { maxDurationMinutes }),
    availability: [{ start, end, status: 'available' as const, confirmed: true, source: 'reply' }, ...(Array.isArray(extra) ? extra : [])]
  });
  const search = (participants: ParticipantSchedule[], durationMinutes: number) => findMatchingWindows(participants, {
    window: { start: 0, end: 72 * hour }, durationMs: durationMinutes * 60 * 1000,
    requiredParticipantIds: participants.map((participant) => participant.id)
  });

  it('allows an event that exactly fills every required participant interval', () => {
    const windows = search([person('a', 13 * hour, 15 * hour)], 120);
    expect(windows).toEqual([expect.objectContaining({
      start: 13 * hour, end: 15 * hour,
      legalStartBounds: { earliest: 13 * hour, latest: 13 * hour }
    })]);
  });

  it.each([[119, 1], [120, 1], [121, 0]])('handles a %i-minute boundary inside a 120-minute interval', (duration, count) => {
    expect(search([person('a', 8 * hour, 10 * hour)], duration)).toHaveLength(count);
  });

  it.each([[120, 1], [300, 0], [301, 0]])('enforces a personal two-hour stay limit for a %i-minute event', (duration, count) => {
    expect(search([person('a', 8 * hour, 18 * hour, 120)], duration)).toHaveLength(count);
  });

  it('returns exact legal start bounds when an interval does not align with a display grid', () => {
    const start = 13 * hour + 7 * 60 * 1000;
    const end = 16 * hour + 12 * 60 * 1000;
    const [window] = search([person('a', start, end)], 90);
    expect(window).toMatchObject({
      start, end,
      legalStartBounds: { earliest: start, latest: end - 90 * 60 * 1000 }
    });
  });

  it('splits around busy or uncertain intervals and never counts the blocked time', () => {
    for (const status of ['unavailable', 'possible'] as const) {
      const windows = findMatchingWindows([{
        id: 'a', name: 'A', required: true,
        availability: [
          { start: 13 * hour, end: 18 * hour, status: 'available', confirmed: true, source: 'reply' },
          { start: 15 * hour, end: 16 * hour, status, confirmed: status === 'unavailable', source: 'reply' }
        ]
      }], { window: { start: 0, end: 24 * hour }, durationMs: 2 * hour, requiredParticipantIds: ['a'] });
      expect(windows.map(({ start, end }) => [start, end])).toEqual([[13 * hour, 15 * hour], [16 * hour, 18 * hour]]);
    }
  });

  it('supports an explicitly included cross-midnight interval', () => {
    const windows = search([person('a', 22 * hour, 26 * hour)], 180);
    expect(windows).toEqual([expect.objectContaining({
      start: 22 * hour, end: 26 * hour,
      legalStartBounds: { earliest: 22 * hour, latest: 23 * hour }
    })]);
  });

  it('returns only intervals covered by every required participant', () => {
    const windows = search([
      person('a', 8 * hour, 14 * hour),
      person('b', 10 * hour, 16 * hour),
      person('c', 12 * hour, 18 * hour)
    ], 120);
    expect(windows.map(({ start, end }) => [start, end])).toEqual([[12 * hour, 14 * hour]]);
  });

  it('satisfies legal-start and full-duration invariants for generated intervals', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1000, max: 5000 }),
      fc.integer({ min: 1, max: 10_000 }),
      fc.integer({ min: 1, max: 10_000 }),
      (start, availableMs, durationMs) => {
        const end = start + availableMs;
        const windows = findMatchingWindows([person('p', start, end)], {
          window: { start: 0, end: 20_000 }, durationMs, requiredParticipantIds: ['p']
        });
        if (availableMs < durationMs) {
          expect(windows).toEqual([]);
          return;
        }
        expect(windows).toHaveLength(1);
        const [window] = windows;
        expect(window!.legalStartBounds.earliest).toBe(window!.start);
        expect(window!.legalStartBounds.latest + durationMs).toBeLessThanOrEqual(window!.end);
        expect(window!.legalStartBounds.latest).toBe(window!.end - durationMs);
      }
    ), { numRuns: 100 });
  });
});
