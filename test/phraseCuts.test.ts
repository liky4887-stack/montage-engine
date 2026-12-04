import { describe, expect, it } from 'vitest';
import { findPhraseGaps, snapToPhraseGap } from '../src/tools/phraseCuts.js';

const words = [
  { word: 'a', start: 0, end: 0.5 },
  { word: 'b', start: 0.6, end: 1.0 },
  { word: 'c', start: 2.0, end: 2.5 }, // 1.0s gap before it
  { word: 'd', start: 3.0, end: 3.5 }, // 0.5s gap before it
];

describe('findPhraseGaps (#6 cut on phrase boundaries)', () => {
  it('finds gaps at or above the 450ms rule, centred', () => {
    const gaps = findPhraseGaps(words);
    expect(gaps).toHaveLength(2);
    expect(gaps[0]).toMatchObject({ startSec: 1.0, endSec: 2.0, gapSec: 1.0, time: 1.5 });
    expect(gaps[1].gapSec).toBeCloseTo(0.5, 5);
  });

  it('respects a custom minimum gap', () => {
    expect(findPhraseGaps(words, 1.2)).toHaveLength(0);
  });
});

describe('snapToPhraseGap', () => {
  it('snaps a wanted cut to the nearest gap within range', () => {
    const gaps = findPhraseGaps(words);
    expect(snapToPhraseGap(1.6, gaps)?.time).toBe(1.5);
  });

  it('returns null rather than cutting mid-word when no gap is near', () => {
    expect(snapToPhraseGap(6.0, findPhraseGaps(words), 1)).toBeNull();
  });
});
