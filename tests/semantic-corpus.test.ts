import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { ingestTranscript } from '../src/core/ingest';
import type { EventRecord } from '../src/core/models';
import { findMatchingWindows } from '../src/core/common-availability';
import { semanticCorpus, type CorpusInterval, type SemanticCorpusCase } from './fixtures/semantic-corpus';

const context = { timeZone: 'Asia/Taipei' };
const event = (): EventRecord => ({
  id: 'semantic-corpus-event', title: '聚會', startDate: '2026-12-21', endDate: '2026-12-31',
  timeZone: context.timeZone, durationMinutes: 120, stepMinutes: 15,
  dayWindow: { startMinute: 9 * 60, endMinute: 23 * 60 }, allowCrossMidnight: false,
  requiredParticipantIds: [], participants: [], messages: [], createdAt: 0, updatedAt: 0
});

function asCorpusInterval(start: number, end: number, status: CorpusInterval['status'], maxDurationMinutes?: number): CorpusInterval {
  const startDate = DateTime.fromMillis(start, { zone: context.timeZone });
  const endDate = DateTime.fromMillis(end, { zone: context.timeZone });
  return {
    date: startDate.toISODate()!,
    startMinute: startDate.hour * 60 + startDate.minute,
    endMinute: endDate.toISODate() === startDate.toISODate() ? endDate.hour * 60 + endDate.minute : 1440,
    status,
    ...(maxDurationMinutes === undefined ? {} : { maxDurationMinutes })
  };
}

function compareCase(testCase: SemanticCorpusCase) {
  const result = ingestTranscript(event(), testCase.text, '2026-12-05');
  const participant = result.participants[0];
  const expected = testCase.expected;
  const actual = participant?.availability.map((interval) => asCorpusInterval(interval.start, interval.end, interval.status, interval.maxDurationMinutes)) ?? [];
  const sort = (items: CorpusInterval[]) => items.sort((a, b) =>
    a.date.localeCompare(b.date) || a.startMinute - b.startMinute || a.endMinute - b.endMinute || a.status.localeCompare(b.status));
  const expectedSorted = sort(expected);
  const actualSorted = sort(actual);
  const exact = JSON.stringify(actualSorted) === JSON.stringify(expectedSorted);
  const reviewShown = result.issues.length > 0 || result.unresolvedQuestions.length > 0 || result.facts.some((fact) => fact.certainty === 'unresolved');
  const confirmedAvailability = participant?.availability.filter((interval) => interval.status === 'available' && interval.confirmed) ?? [];
  return { result, exact, reviewShown, confirmedAvailability, expectedSorted, actualSorted };
}

describe('annotated semantic corpus', () => {
  it('keeps multiple speakers separate and never turns unrelated chatter into availability', () => {
    const result = ingestTranscript(event(), '甲：12/22 13:00到18:00有空\n乙：最近好想吃火鍋，晚點回覆', '2026-12-05');
    const participants = result.participants;
    const searchWindow = {
      start: DateTime.fromISO('2026-12-22T00:00', { zone: context.timeZone }).toMillis(),
      end: DateTime.fromISO('2026-12-23T00:00', { zone: context.timeZone }).toMillis()
    };

    expect(participants.map((participant) => participant.name)).toEqual(['甲', '乙']);
    expect(participants[0]?.availability.map((item) => asCorpusInterval(item.start, item.end, item.status))).toEqual([
      { date: '2026-12-22', startMinute: 13 * 60, endMinute: 18 * 60, status: 'available' }
    ]);
    expect(participants[1]?.availability).toEqual([]);
    expect(findMatchingWindows(participants, {
      window: searchWindow,
      durationMs: 120 * 60_000,
      requiredParticipantIds: participants.map((participant) => participant.id)
    })).toEqual([]);
  });

  it('measures versioned synthetic design and held-out utterances without treating ambiguity as confirmed time', () => {
    const metricsBySplit = Object.fromEntries(['design-v1', 'calibration-v1', 'heldout-v2'].map((split) => {
      const cases = semanticCorpus.filter((item) => item.split === split);
      const comparisons = cases.map((testCase) => ({ testCase, comparison: compareCase(testCase) }));
      const deterministic = comparisons.filter(({ testCase }) => !testCase.requiresConfirmation);
      const expectedReview = comparisons.filter(({ testCase }) => testCase.requiresConfirmation);
      const expectedIntervals = comparisons.flatMap(({ testCase }) => testCase.expected);
      const actualConfirmed = comparisons.flatMap(({ comparison }) => (comparison.result.participants[0]?.availability ?? [])
        .filter((interval) => (interval.status === 'available' || interval.status === 'unavailable') && interval.confirmed)
        .map((interval) => asCorpusInterval(interval.start, interval.end, interval.status, interval.maxDurationMinutes)));
      const matched = [...actualConfirmed];
      let exactAcceptedFacts = 0;
      for (const expected of expectedIntervals) {
        const index = matched.findIndex((actual) => JSON.stringify(actual) === JSON.stringify(expected));
        if (index >= 0) {
          exactAcceptedFacts += 1;
          matched.splice(index, 1);
        }
      }
      const completeCases = deterministic.filter(({ comparison }) => comparison.exact).length;
      const falseClarifications = deterministic.filter(({ comparison }) => comparison.reviewShown).length;
      const confirmedReviewCases = expectedReview.filter(({ comparison }) => comparison.reviewShown && comparison.confirmedAvailability.length === 0).length;
      const manualConfirmationCases = comparisons.filter(({ comparison }) => comparison.reviewShown).length;
      const unsafeReviewFacts = expectedReview.flatMap(({ testCase, comparison }) => comparison.confirmedAvailability.length
        ? [{ id: testCase.id, text: testCase.text, count: comparison.confirmedAvailability.length }]
        : []);
      const mismatches = comparisons.filter(({ comparison }) => !comparison.exact).slice(0, 12).map(({ testCase, comparison }) => ({
        id: testCase.id,
        text: testCase.text,
        expected: comparison.expectedSorted,
        actual: comparison.actualSorted,
        issues: comparison.result.issues.map((issue) => issue.code)
      }));
      return [split, {
        total: cases.length,
        completeParseCoverage: { numerator: completeCases, denominator: deterministic.length },
        exactAcceptedFactPrecision: { numerator: exactAcceptedFacts, denominator: actualConfirmed.length },
        manualConfirmationRate: { numerator: manualConfirmationCases, denominator: cases.length },
        expectedConfirmationCapture: { numerator: confirmedReviewCases, denominator: expectedReview.length },
        falseClarificationRate: { numerator: falseClarifications, denominator: deterministic.length },
        unsafeReviewFacts,
        mismatches
      }];
    }));

    console.info(`SEMANTIC_CORPUS_METRICS=${JSON.stringify(metricsBySplit)}`);
    expect(semanticCorpus.filter((item) => item.split === 'design-v1')).toHaveLength(100);
    expect(semanticCorpus.filter((item) => item.split === 'calibration-v1')).toHaveLength(50);
    expect(semanticCorpus.filter((item) => item.split === 'heldout-v2')).toHaveLength(50);
    expect(semanticCorpus).toHaveLength(200);
    for (const [, metricValue] of Object.entries(metricsBySplit)) {
      const metrics = metricValue as {
        completeParseCoverage: { numerator: number; denominator: number };
        exactAcceptedFactPrecision: { numerator: number; denominator: number };
        manualConfirmationRate: { numerator: number; denominator: number };
        expectedConfirmationCapture: { numerator: number; denominator: number };
        falseClarificationRate: { numerator: number; denominator: number };
        unsafeReviewFacts: unknown[];
      };
      expect(metrics.completeParseCoverage.numerator / metrics.completeParseCoverage.denominator).toBeGreaterThanOrEqual(0.95);
      expect(metrics.exactAcceptedFactPrecision.numerator / metrics.exactAcceptedFactPrecision.denominator).toBeGreaterThanOrEqual(0.99);
      expect(metrics.falseClarificationRate.numerator).toBe(0);
      expect(metrics.unsafeReviewFacts).toEqual([]);
      if (metrics.expectedConfirmationCapture.denominator > 0) {
        expect(metrics.expectedConfirmationCapture.numerator).toBe(metrics.expectedConfirmationCapture.denominator);
        expect(metrics.manualConfirmationRate.numerator).toBeGreaterThan(0);
      }
    }
  });
});
