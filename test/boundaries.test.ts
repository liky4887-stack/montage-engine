import { describe, expect, it } from 'vitest';
import { snapStart, snapEnd, snapSegment, findNearestSilence, WordToken } from '../src/pipeline/boundaries.js';

const W: WordToken[] = [
  { text: 'Hello.', start: 1.0, end: 1.5 },
  { text: 'this', start: 2.0, end: 2.3 },
  { text: 'is', start: 2.3, end: 2.5 },
  { text: 'a', start: 2.5, end: 2.6 },
  { text: 'test.', start: 2.6, end: 3.0 },
  { text: 'And', start: 5.0, end: 5.3 },
  { text: 'more.', start: 5.3, end: 5.8 },
];

describe('boundary snapping (ported from claude-shorts)', () => {
  it('snaps start to a sentence start inside the window', () => {
    expect(snapStart(W, 2.1)).toBe(2.0); // "this" follows "Hello."
  });

  it('snaps start to the nearest word when no sentence start qualifies', () => {
    expect(snapStart(W, 2.45, 0.3)).toBe(2.5);
  });

  it('returns the proposal when nothing is in range', () => {
    expect(snapStart(W, 9.0)).toBe(9.0);
  });

  it('snaps end to a sentence end plus pad', () => {
    expect(snapEnd(W, 2.8)).toBeCloseTo(3.3, 5); // test. ends 3.0 + 0.3 pad
  });

  it('extends end to the next sentence boundary within 3s', () => {
    // proposed end mid-sentence at 2.2 (before "test."); next boundary is "test." at 3.0
    expect(snapEnd(W, 2.35)).toBeCloseTo(3.3, 5);
  });

  it('falls back to the nearest word end when no sentence boundary is near', () => {
    const ragged: WordToken[] = [
      { text: 'one', start: 0, end: 1 },
      { text: 'two', start: 1.2, end: 2 },
    ];
    expect(snapEnd(ragged, 1.9, 0.5)).toBeCloseTo(2.3, 5);
  });

  it('finds the nearest silence midpoint', () => {
    const silences = [{ start: 3.0, end: 4.0 }, { start: 8.0, end: 9.0 }];
    expect(findNearestSilence(silences, 3.6)).toBeCloseTo(3.5, 5);
    expect(findNearestSilence(silences, 20)).toBeNull();
  });

  it('prefers silence midpoints at segment edges and clamps duration', () => {
    const silences = [{ start: 1.8, end: 2.0 }, { start: 3.0, end: 5.0 }];
    const r = snapSegment(W, silences, { start: 2.1, end: 2.8 }, 30);
    expect(r.start).toBeLessThanOrEqual(2.0);
    expect(r.end).toBeGreaterThanOrEqual(3.0);
    expect(r.end - r.start).toBeGreaterThanOrEqual(5);
  });

  it('enforces the 5s minimum and 60s maximum', () => {
    const r = snapSegment(W, [], { start: 2.0, end: 2.05 }, 30);
    expect(r.end - r.start).toBeGreaterThanOrEqual(5);
    const long = snapSegment(W, [], { start: 0, end: 100 }, 200);
    expect(long.end - long.start).toBeLessThanOrEqual(60);
  });
});
