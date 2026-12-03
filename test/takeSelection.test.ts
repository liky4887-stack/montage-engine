import { describe, expect, it } from 'vitest';
import { selectTakes, sentenceCoverage, Take } from '../src/pipeline/takeSelection.js';

const toks = (text: string, from: number, step = 0.4) =>
  text.split(/\s+/).map((t, i) => ({ text: t, start: from + i * step, end: from + i * step + 0.3 }));

describe('take selection (ported from ghost-editor)', () => {
  const sentences = [
    'welcome back to the show',
    'today we fix your audio',
    'never said this line',
  ];

  const take1: Take = {
    id: 't1',
    index: 0,
    words: [
      ...toks('welcome back to the show', 0),
      ...toks('today we fix your audio', 10),
    ],
  };
  // Later take re-records only the first sentence, better.
  const take2: Take = { id: 't2', index: 1, words: toks('welcome back to the show', 100) };

  it('measures sentence coverage against a take', () => {
    expect(sentenceCoverage(sentences[0], take1)).toBe(1);
    expect(sentenceCoverage(sentences[2], take1)).toBeLessThan(0.6);
  });

  it('prefers the later take on equal coverage', () => {
    const r = selectTakes(sentences, [take1, take2]);
    const first = r.chosen.find((c) => c.sentenceIndex === 0);
    expect(first?.takeId).toBe('t2');
  });

  it('flags lines that were never recorded instead of inventing them', () => {
    const r = selectTakes(sentences, [take1, take2]);
    expect(r.missing).toEqual([2]);
    expect(r.chosen.find((c) => c.sentenceIndex === 2)).toBeUndefined();
  });

  it('keeps consecutive sentences from one take as a run', () => {
    const r = selectTakes(sentences.slice(0, 2), [take1]);
    expect(r.runs).toEqual([[0, 1]]);
  });

  it('computes cut points with pads clamped to neighbouring words', () => {
    const r = selectTakes([sentences[0]], [take1]);
    const c = r.chosen[0];
    // a = first word start (0) - 0.12, clamped at 0
    expect(c.start).toBeCloseTo(0, 5);
    // b = last word end (1.9) + 0.25, clamped to next word start (10)
    expect(c.end).toBeCloseTo(2.15, 5);
  });

  it('marks pauses over 1s inside a take as internal cuts', () => {
    const gapped: Take = {
      id: 'g',
      index: 0,
      words: [
        { text: 'welcome', start: 0, end: 0.4 },
        { text: 'back', start: 0.5, end: 0.8 },
        { text: 'to', start: 3.0, end: 3.2 }, // 2.2s pause before this word
        { text: 'the', start: 3.3, end: 3.5 },
        { text: 'show', start: 3.6, end: 4.0 },
      ],
    };
    const r = selectTakes([sentences[0]], [gapped]);
    expect(r.chosen[0].internalCuts).toHaveLength(1);
    expect(r.chosen[0].internalCuts[0].from).toBeGreaterThan(0.8);
    expect(r.chosen[0].internalCuts[0].to).toBeLessThan(3.0);
  });
});
