import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';

const intervalsPromise = import('../src/core/intervals.ts').catch(() => ({} as typeof import('../src/core/intervals.ts')));
const schedulingPromise = import('../src/core/scheduling.ts').catch(() => ({} as typeof import('../src/core/scheduling.ts')));

type Interval = { start: number; end: number };

describe('exact interval arithmetic', () => {
  it('exposes merge, intersection, and subtraction operations', async () => {
    const core = await intervalsPromise;
    expect(core.mergeIntervals).toBeTypeOf('function');
    expect(core.intersectIntervals).toBeTypeOf('function');
    expect(core.subtractIntervals).toBeTypeOf('function');
  });

  it('merges overlap and adjacency without changing endpoints', async () => {
    const core = await intervalsPromise;
    if (typeof core.mergeIntervals !== 'function') throw new Error('mergeIntervals is not implemented');
    expect(core.mergeIntervals([{ start: 10, end: 20 }, { start: 20, end: 25 }, { start: 18, end: 30 }])).toEqual([{ start: 10, end: 30 }]);
  });

  it('computes half-open intersection and subtraction precisely', async () => {
    const core = await intervalsPromise;
    if (typeof core.intersectIntervals !== 'function' || typeof core.subtractIntervals !== 'function') throw new Error('interval operations are not implemented');
    expect(core.intersectIntervals([{ start: 5, end: 15 }], [{ start: 15, end: 20 }])).toEqual([]);
    expect(core.subtractIntervals([{ start: 10, end: 30 }], [{ start: 15, end: 20 }])).toEqual([{ start: 10, end: 15 }, { start: 20, end: 30 }]);
  });

  it('never rounds an interval outward', async () => {
    const core = await intervalsPromise;
    if (typeof core.mergeIntervals !== 'function') throw new Error('mergeIntervals is not implemented');
    const exact: Interval[] = [{ start: 15 * 60 * 1000 + 10 * 60 * 1000, end: 16 * 60 * 1000 + 40 * 60 * 1000 }];
    expect(core.mergeIntervals(exact)).toEqual(exact);
  });

  it('preserves every input interval and exact endpoints for generated ranges', async () => {
    const core = await intervalsPromise;
    if (typeof core.mergeIntervals !== 'function') throw new Error('mergeIntervals is not implemented');
    fc.assert(fc.property(
      fc.array(fc.tuple(fc.integer({ min: -1000, max: 1000 }), fc.integer({ min: 1, max: 1000 })), { minLength: 1, maxLength: 40 }),
      (pairs) => {
        const input = pairs.map(([start, duration]) => ({ start, end: start + duration }));
        const merged = core.mergeIntervals(input);
        for (let index = 1; index < merged.length; index += 1) {
          expect(merged[index - 1]!.end).toBeLessThan(merged[index]!.start);
        }
        for (const interval of input) {
          expect(merged.some((candidate) => candidate.start <= interval.start && candidate.end >= interval.end)).toBe(true);
        }
        for (const interval of merged) {
          expect(input.some((item) => item.start === interval.start)).toBe(true);
          expect(input.some((item) => item.end === interval.end)).toBe(true);
        }
      }
    ), { numRuns: 100 });
  });
});

describe('candidate scheduling', () => {
  it('exposes exact full-duration candidate calculation', async () => {
    const core = await schedulingPromise;
    expect(core.findCandidateSlots).toBeTypeOf('function');
  });

  it('counts only people who cover the whole activity interval', async () => {
    const core = await schedulingPromise;
    if (typeof core.findCandidateSlots !== 'function') throw new Error('findCandidateSlots is not implemented');
    const result = core.findCandidateSlots({
      participants: [
        { id: 'a', name: 'A', required: false, availability: [{ start: 1000, end: 8200, status: 'available', confirmed: true, source: 'test' }] },
        { id: 'b', name: 'B', required: false, availability: [{ start: 2800, end: 7300, status: 'available', confirmed: true, source: 'test' }] },
        { id: 'c', name: 'C', required: false, availability: [{ start: 4600, end: 10000, status: 'available', confirmed: true, source: 'test' }] }
      ],
      window: { start: 1000, end: 10000 },
      durationMs: 5400,
      stepMs: 900,
      requiredParticipantIds: []
    });
    const atStart = result.find((slot) => slot.start === 1000);
    expect(atStart?.attendingIds).toEqual(['a']);
  });

  it('excludes possible and unconfirmed intervals from definite attendance', async () => {
    const core = await schedulingPromise;
    if (typeof core.findCandidateSlots !== 'function') throw new Error('findCandidateSlots is not implemented');
    const result = core.findCandidateSlots({
      participants: [{ id: 'p', name: 'P', required: false, availability: [{ start: 0, end: 7200, status: 'possible', confirmed: false, source: 'test' }] }],
      window: { start: 0, end: 7200 }, durationMs: 3600, stepMs: 1800, requiredParticipantIds: []
    });
    expect(result.every((slot) => slot.attendingIds.length === 0)).toBe(true);
  });

  it('keeps a candidate within its allowed daily window and reports required members', async () => {
    const core = await schedulingPromise;
    if (typeof core.findCandidateSlots !== 'function') throw new Error('findCandidateSlots is not implemented');
    const result = core.findCandidateSlots({
      participants: [{ id: 'p', name: 'P', required: true, availability: [{ start: 0, end: 10000, status: 'available', confirmed: true, source: 'test' }] }],
      window: { start: 1000, end: 9000 }, durationMs: 3600, stepMs: 900, requiredParticipantIds: ['p']
    });
    expect(result.every((slot) => slot.start >= 1000 && slot.end <= 9000 && slot.requiredPresent)).toBe(true);
  });

  it('includes exact availability boundaries that do not align with the display step', async () => {
    const core = await schedulingPromise;
    if (typeof core.findCandidateSlots !== 'function') throw new Error('findCandidateSlots is not implemented');
    const result = core.findCandidateSlots({
      participants: [{ id: 'p', name: 'P', required: false, availability: [{ start: 910, end: 6310, status: 'available', confirmed: true, source: '15:10-16:40' }] }],
      window: { start: 0, end: 10000 }, durationMs: 5400, stepMs: 900, requiredParticipantIds: []
    });
    expect(result.some((slot) => slot.start === 910 && slot.end === 6310 && slot.attendingIds.includes('p'))).toBe(true);
  });
});
