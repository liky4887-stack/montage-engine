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
});
