import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { findCandidateSlots } from '../src/core/scheduling';

describe('availability workload', () => {
  it('calculates 50 people across 31 days in under 500 ms', () => {
    const rangeStart = DateTime.fromISO('2027-01-01T00:00', { zone: 'UTC' }).toMillis();
    const rangeEnd = DateTime.fromISO('2027-02-01T00:00', { zone: 'UTC' }).toMillis();
    const participants = Array.from({ length: 50 }, (_, index) => ({
      id: `p${index}`, name: `Member ${index + 1}`, required: false,
      availability: [{ start: rangeStart, end: rangeEnd, status: 'available' as const, confirmed: true, source: 'benchmark' }]
    }));
    const startedAt = performance.now();
    let candidates = 0;
    for (let day = 0; day < 31; day += 1) {
      const date = DateTime.fromISO('2027-01-01', { zone: 'UTC' }).plus({ days: day });
      candidates += findCandidateSlots({
        participants,
        window: { start: date.set({ hour: 9 }).toMillis(), end: date.set({ hour: 23 }).toMillis() },
        durationMs: 120 * 60_000,
        stepMs: 15 * 60_000,
        requiredParticipantIds: []
      }).length;
    }
    const elapsedMs = performance.now() - startedAt;
    console.info(`PERFORMANCE_BENCHMARK=${JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, participants: 50, days: 31, stepMinutes: 15, candidateCount: candidates, elapsedMs: Number(elapsedMs.toFixed(2)), thresholdMs: 500 })}`);
    expect(candidates).toBeGreaterThan(1000);
    expect(elapsedMs).toBeLessThan(500);
  });
});
