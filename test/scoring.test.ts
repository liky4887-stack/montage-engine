import { describe, expect, it } from 'vitest';
import { DIMENSION_WEIGHTS, weightedTotal, scoreCandidates, heuristicScorer } from '../src/pipeline/segmentScoring.js';
import type { WordToken } from '../src/pipeline/boundaries.js';

const toks = (text: string, from: number, step = 0.35): WordToken[] =>
  text.split(/\s+/).map((t, i) => ({ text: t, start: from + i * step, end: from + i * step + 0.3 }));

describe('segment scoring (rubric ported from claude-shorts)', () => {
  it('weights match the rubric and sum to 1', () => {
    expect(DIMENSION_WEIGHTS.hook).toBe(0.3);
    expect(DIMENSION_WEIGHTS.coherence).toBe(0.25);
    expect(DIMENSION_WEIGHTS.emotion).toBe(0.2);
    expect(DIMENSION_WEIGHTS.value).toBe(0.15);
    expect(DIMENSION_WEIGHTS.payoff).toBe(0.1);
    const sum = Object.values(DIMENSION_WEIGHTS).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 10);
  });

  it('weighted total combines dimensions on a 0-100 scale', () => {
    expect(weightedTotal({ hook: 100, coherence: 100, emotion: 100, value: 100, payoff: 100 })).toBe(100);
    expect(weightedTotal({ hook: 0, coherence: 0, emotion: 0, value: 0, payoff: 0 })).toBe(0);
    expect(weightedTotal({ hook: 100, coherence: 0, emotion: 0, value: 0, payoff: 0 })).toBe(30);
  });

  it('scores a strong hook higher than filler', () => {
    const strong = heuristicScorer.score(toks('why do 90 percent of people fail at this. let me show you the fix today', 0));
    const weak = heuristicScorer.score(toks('um so like basically we um talk about stuff and things', 0));
    expect(strong.hook).toBeGreaterThan(weak.hook);
    expect(strong.value).toBeGreaterThan(weak.value);
  });

  it('ranks candidates and applies the threshold', () => {
    const words = [
      ...toks('um so like basically nothing much happens here at all really.', 0),
      ...toks('stop making this 5 minute mistake right now! here is exactly how you fix it in 3 steps.', 20),
    ];
    const ranked = scoreCandidates(words, [{ start: 0, end: 7 }, { start: 20, end: 30 }], { threshold: 40 });
    expect(ranked.length).toBeGreaterThanOrEqual(1);
    expect(ranked[0].start).toBe(20);
    for (const r of ranked) expect(r.total).toBeGreaterThanOrEqual(40);
    // descending order
    for (let i = 1; i < ranked.length; i++) expect(ranked[i - 1].total).toBeGreaterThanOrEqual(ranked[i].total);
  });

  it('keeps every dimension inside 0-100 on empty input', () => {
    const s = heuristicScorer.score([]);
    for (const v of Object.values(s)) expect(v).toBe(0);
  });
});
