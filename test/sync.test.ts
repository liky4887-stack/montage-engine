import { describe, expect, it } from 'vitest';
import { snapWordsToOnsets } from '../src/pipeline/sync.js';

describe('snapWordsToOnsets', () => {
  it('snaps a late word to the measured onset inside the window', () => {
    // whisper said 10.22, speech onset measured at 9.28: 940ms correction,
    // needs a caller-chosen wide window (default 0.6s stays conservative)
    const [w] = snapWordsToOnsets([{ word: 'لو', start: 10.22, end: 10.5 }], [9.28], 1.0);
    expect(w.start).toBeCloseTo(9.28);
    expect(w.end).toBeCloseTo(9.56);
  });

  it('leaves words alone when no onset is within the window', () => {
    const [w] = snapWordsToOnsets([{ word: 'a', start: 5, end: 5.4 }], [4.2, 6.0]);
    expect(w.start).toBe(5);
  });

  it('respects a custom window', () => {
    const [w] = snapWordsToOnsets([{ word: 'a', start: 5, end: 5.4 }], [5.3], 0.2);
    expect(w.start).toBe(5); // 300ms out, beyond the 200ms window
  });

  it('keeps word starts monotonic after snapping', () => {
    const ws = snapWordsToOnsets(
      [
        { word: 'a', start: 1.0, end: 1.3 },
        { word: 'b', start: 1.4, end: 1.8 },
      ],
      [0.9, 0.85]
    );
    expect(ws[1].start).toBeGreaterThanOrEqual(ws[0].start);
    expect(ws[1].end).toBeGreaterThan(ws[1].start);
  });

  it('returns a copy; input is untouched', () => {
    const input = [{ word: 'a', start: 1, end: 1.2 }];
    const out = snapWordsToOnsets(input, [1.1]);
    expect(out[0].start).toBeCloseTo(1.1);
    expect(input[0].start).toBe(1);
  });

  it('no onsets means no change', () => {
    const [w] = snapWordsToOnsets([{ word: 'a', start: 1, end: 1.2 }], []);
    expect(w.start).toBe(1);
  });

  it('never collapses two words onto the same onset (2026-12-04 collapse bug)', () => {
    // one strong onset at 30.01, whisper spaced five words across 1.2s:
    // v1 snapped all five to 30.012; v2 must keep them distinct and ordered
    const words = [0, 1, 2, 3, 4].map((i) => ({
      word: `w${i}`,
      start: 30.01 + i * 0.25,
      end: 30.01 + i * 0.25 + 0.2,
    }));
    const out = snapWordsToOnsets(words, [30.01]);
    const starts = out.map((w) => w.start);
    expect(new Set(starts).size).toBe(5);
    for (let i = 1; i < 5; i++) {
      expect(starts[i]).toBeGreaterThanOrEqual(starts[i - 1] + 0.06);
    }
  });

  it('consumes each onset at most once', () => {
    const out = snapWordsToOnsets(
      [
        { word: 'a', start: 1.0, end: 1.2 },
        { word: 'b', start: 1.1, end: 1.3 },
      ],
      [1.0, 1.14]
    );
    expect(out[0].start).toBeCloseTo(1.0);
    expect(out[1].start).toBeCloseTo(1.14);
    // an onset closer than the 60ms minimum word gap is refused
    const tight = snapWordsToOnsets(
      [
        { word: 'a', start: 1.0, end: 1.2 },
        { word: 'b', start: 1.05, end: 1.3 },
      ],
      [1.0, 1.02]
    );
    expect(tight[1].start).toBeGreaterThanOrEqual(1.06);
  });

  it('snaps each word to its own onset when onsets line up 1:1', () => {
    const out = snapWordsToOnsets(
      [
        { word: 'a', start: 1.0, end: 1.3 },
        { word: 'b', start: 1.5, end: 1.8 },
        { word: 'c', start: 2.0, end: 2.3 },
      ],
      [2.04, 1.04, 1.52]
    );
    expect(out.map((w) => w.start)).toEqual([1.04, 1.52, 2.04]);
  });

  it('keeps whisper time when the only onsets are beyond the default window', () => {
    const [w] = snapWordsToOnsets([{ word: 'a', start: 5, end: 5.4 }], [4.4, 5.6]);
    expect(w.start).toBe(5);
  });
});
