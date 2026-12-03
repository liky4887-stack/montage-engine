// Segment scoring rubric ported from claude-shorts (MIT) SKILL.md step 4.
// claude-shorts has a model judge each candidate; montage-engine ships a
// deterministic heuristic scorer so ranking works offline, and exposes the
// Scorer interface so an AI scorer can replace it later without changing callers.

import type { WordToken } from './boundaries.js';

export const DIMENSION_WEIGHTS = {
  hook: 0.3,
  coherence: 0.25,
  emotion: 0.2,
  value: 0.15,
  payoff: 0.1,
} as const;

export type Dimension = keyof typeof DIMENSION_WEIGHTS;
export type DimensionScores = Record<Dimension, number>; // each 0-100

export type ScoredSegment = {
  start: number;
  end: number;
  scores: DimensionScores;
  total: number; // weighted, 0-100
  hookLine: string; // first words, for a 3-second text overlay
  rationale: string;
};

export interface Scorer {
  score(words: WordToken[]): DimensionScores;
}

const HOOK_WORDS = new Set([
  'never', 'always', 'secret', 'mistake', 'mistakes', 'free', 'stop', 'why', 'how',
  'nobody', 'everyone', 'truth', 'wrong', 'best', 'worst', 'hack', 'proven',
]);
const EMOTION_WORDS = new Set([
  'love', 'hate', 'amazing', 'insane', 'crazy', 'shocking', 'unbelievable',
  'terrible', 'incredible', 'brutal', 'honestly', 'literally',
]);
const CTA_WORDS = new Set(['subscribe', 'follow', 'try', 'remember', 'download', 'join', 'share', 'comment']);
const FILLERS = new Set(['um', 'uh', 'like', 'basically', 'actually', 'literally', 'right']);

const clamp100 = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

function wordsInRange(words: WordToken[], from: number, to: number): WordToken[] {
  return words.filter((w) => w.start >= from && w.end <= to);
}

// Heuristic scorer: honest, deterministic, no AI. Each dimension 0-100.
export const heuristicScorer: Scorer = {
  score(words) {
    if (words.length === 0) return { hook: 0, coherence: 0, emotion: 0, value: 0, payoff: 0 };
    const start = words[0].start;
    const end = words[words.length - 1].end;
    const dur = Math.max(end - start, 0.001);
    const text = words.map((w) => w.text).join(' ');
    const lower = text.toLowerCase();
    const tokens = lower.split(/\s+/);

    // Hook: signals in the first 3 seconds.
    const first3 = wordsInRange(words, start, start + 3).map((w) => w.text.toLowerCase());
    let hook = 20;
    if (first3.some((t) => HOOK_WORDS.has(t.replace(/[^a-z]/g, '')))) hook += 40;
    if (first3.some((t) => /\d/.test(t))) hook += 20;
    if (first3.join(' ').includes('?')) hook += 20;
    if (first3.some((t) => /^(you|your|youre|you're)\b/.test(t))) hook += 10;

    // Coherence: starts and ends on sentence boundaries, sane duration (15-55s ideal).
    let coherence = 30;
    if (!/^[a-z]*[,;:]/.test(words[0].text.trim().toLowerCase())) coherence += 20;
    if (/[.?!]["']?$/.test(words[words.length - 1].text.trim())) coherence += 30;
    if (dur >= 15 && dur <= 55) coherence += 20;
    else if (dur >= 10 && dur <= 60) coherence += 10;

    // Emotion: intensifiers, exclamation, pace.
    const emotionHits = tokens.filter((t) => EMOTION_WORDS.has(t.replace(/[^a-z]/g, ''))).length;
    let emotion = Math.min(70, emotionHits * 25);
    if (text.includes('!')) emotion += 20;
    const wps = words.length / dur;
    if (wps > 2.2) emotion += 10; // fast pace reads as energy

    // Value: numbers, imperatives, low filler density.
    const numbers = tokens.filter((t) => /\d/.test(t)).length;
    const fillers = tokens.filter((t) => FILLERS.has(t)).length;
    let value = 20 + Math.min(40, numbers * 10);
    value += Math.max(0, 40 - fillers * 8);

    // Payoff: ending punctuation or call to action in the last sentence.
    const lastWords = tokens.slice(-12);
    let payoff = 20;
    if (/[.?!]["']?$/.test(words[words.length - 1].text.trim())) payoff += 30;
    if (lastWords.some((t) => CTA_WORDS.has(t.replace(/[^a-z]/g, '')))) payoff += 50;

    return {
      hook: clamp100(hook),
      coherence: clamp100(coherence),
      emotion: clamp100(emotion),
      value: clamp100(value),
      payoff: clamp100(payoff),
    };
  },
};

export function weightedTotal(scores: DimensionScores): number {
  let total = 0;
  for (const dim of Object.keys(DIMENSION_WEIGHTS) as Dimension[]) {
    total += scores[dim] * DIMENSION_WEIGHTS[dim];
  }
  return Math.round(total * 100) / 100;
}

export function scoreCandidates(
  words: WordToken[],
  candidates: { start: number; end: number }[],
  opts: { scorer?: Scorer; threshold?: number } = {}
): ScoredSegment[] {
  const scorer = opts.scorer ?? heuristicScorer;
  const threshold = opts.threshold ?? 60;
  const out: ScoredSegment[] = [];
  for (const c of candidates) {
    const segWords = wordsInRange(words, c.start, c.end);
    if (segWords.length === 0) continue;
    const scores = scorer.score(segWords);
    const total = weightedTotal(scores);
    const hookLine = segWords.slice(0, 8).map((w) => w.text).join(' ');
    const strongest = (Object.keys(scores) as Dimension[]).sort((a, b) => scores[b] - scores[a])[0];
    out.push({
      start: c.start,
      end: c.end,
      scores,
      total,
      hookLine,
      rationale: `strongest dimension: ${strongest} (${scores[strongest]}/100, heuristic)`,
    });
  }
  return out.filter((s) => s.total >= threshold).sort((a, b) => b.total - a.total);
}
