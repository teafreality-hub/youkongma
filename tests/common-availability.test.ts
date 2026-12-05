import { describe, expect, it } from 'vitest';
import { findCommonAvailability } from '../src/core/common-availability';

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
