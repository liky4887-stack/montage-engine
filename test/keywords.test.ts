import { describe, expect, it } from 'vitest';
import { pickKeywords } from '../src/tools/keywords.js';

const words = [
  { word: 'a', start: 0.0, end: 0.4 },
  { word: 'b', start: 1.0, end: 1.4, estimated: true },
  { word: 'c', start: 2.5, end: 2.9 },
  { word: 'd', start: 3.0, end: 3.4 },
  { word: 'e', start: 10.0, end: 10.4 },
  { word: 'f', start: 12.0, end: 12.4 },
  { word: 'g', start: 14.0, end: 14.4 },
  { word: 'h', start: 16.0, end: 16.4 },
  { word: 'i', start: 18.0, end: 18.4 },
  { word: 'j', start: 20.0, end: 20.4 },
];

describe('pickKeywords (#4 emphasis discipline)', () => {
  it('never picks an estimated word', () => {
    const r = pickKeywords(words, [0, 1, 2]);
    expect(r.picked).toEqual([0, 2]);
    expect(r.dropped).toEqual([{ index: 1, reason: 'estimated' }]);
  });

  it('enforces the 2s minimum spacing', () => {
    const r = pickKeywords(words, [2, 3]); // 2.5 and 3.0: 0.5s apart
    expect(r.picked).toEqual([2]);
    expect(r.dropped).toEqual([{ index: 3, reason: 'too-close' }]);
  });

  it('caps emphasis at 5 per 30s window', () => {
    const r = pickKeywords(words, [4, 5, 6, 7, 8, 9]); // six candidates, 2s apart, all in one 30s window
    expect(r.picked).toEqual([4, 5, 6, 7, 8]);
    expect(r.dropped).toEqual([{ index: 9, reason: 'window-full' }]);
  });

  it('keeps sparse picks and reports underfilled windows instead of inventing emphasis', () => {
    const r = pickKeywords(words, [4]);
    expect(r.picked).toEqual([4]);
    expect(r.underfilledWindows).toEqual([{ windowStartSec: 0, picked: 1, target: 3 }]);
  });

  it('ignores out-of-range and duplicate candidates', () => {
    const r = pickKeywords(words, [2, 2, 99, -1]);
    expect(r.picked).toEqual([2]);
  });
});
