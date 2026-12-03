// Take selection ported from ghost-editor (MIT) references/take-selection.md.
// Deterministic rules over whisper word tokens; no AI calls. Sentences that were
// never recorded are reported missing, never fabricated (rule 7).

import type { WordToken } from './boundaries.js';

export type Take = {
  id: string;
  index: number; // later index = later recording pass; later takes win ties
  words: WordToken[];
};

export type ChosenTake = {
  sentenceIndex: number;
  takeId: string;
  coverage: number; // fraction of the sentence's words found in the take
  start: number; // cut point a: first word start - 0.12, clamped to previous word end
  end: number; // cut point b: last word end + 0.25, clamped to next word start
  internalCuts: { from: number; to: number }[]; // pauses > 1s to remove inside the take
};

export type TakeSelectionResult = {
  chosen: ChosenTake[];
  missing: number[]; // sentence indexes never said (rule 7: flag, never invent)
  runs: number[][]; // groups of consecutive sentence indexes from one take (keep as one segment)
};

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// Coverage = fraction of the sentence's words that appear in the take's words.
export function sentenceCoverage(sentence: string, take: Take): number {
  const want = normalizeWords(sentence);
  if (want.length === 0) return 0;
  const have = new Set(normalizeWords(take.words.map((w) => w.text).join(' ')));
  let hit = 0;
  for (const w of want) if (have.has(w)) hit++;
  return hit / want.length;
}

// Locate the sentence's word span inside the take: the longest run of take words
// matching the sentence's word sequence in order. Returns word indexes into take.words.
function locateSpan(sentence: string, take: Take): { first: number; last: number } | null {
  const want = normalizeWords(sentence);
  if (want.length === 0) return null;
  const got = take.words.map((w) => normalizeWords(w.text)[0] ?? '');
  let bestStart = -1;
  let bestScore = 0;
  for (let i = 0; i <= got.length - 1; i++) {
    let score = 0;
    let j = 0;
    for (let k = i; k < got.length && j < want.length; k++) {
      if (got[k] === want[j]) {
        score++;
        j++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestStart = i;
    }
  }
  if (bestStart === -1 || bestScore === 0) return null;
  // Walk forward from bestStart consuming in-order matches to find the last matched index.
  let j = 0;
  let last = bestStart;
  for (let k = bestStart; k < got.length && j < want.length; k++) {
    if (got[k] === want[j]) {
      last = k;
      j++;
    }
  }
  return { first: bestStart, last };
}

export function selectTakes(
  sentences: string[],
  takes: Take[],
  opts: { minCoverage?: number; startPad?: number; endPad?: number } = {}
): TakeSelectionResult {
  const minCoverage = opts.minCoverage ?? 0.6;
  const startPad = opts.startPad ?? 0.12; // rule: a = first word - 0.10..0.15
  const endPad = opts.endPad ?? 0.25; // rule: b = last word + 0.20..0.30

  const chosen: ChosenTake[] = [];
  const missing: number[] = [];

  sentences.forEach((sentence, si) => {
    const candidates = takes
      .map((take) => ({ take, coverage: sentenceCoverage(sentence, take) }))
      .filter((c) => c.coverage >= minCoverage)
      .sort((a, b) => a.take.index - b.take.index); // later takes win
    const pick = candidates[candidates.length - 1];
    if (!pick) {
      missing.push(si); // rule 7: a line never said is flagged, never fabricated
      return;
    }
    const span = locateSpan(sentence, pick.take);
    if (!span) {
      missing.push(si);
      return;
    }
    const first = pick.take.words[span.first];
    const last = pick.take.words[span.last];
    const prev = span.first > 0 ? pick.take.words[span.first - 1] : null;
    const next = span.last < pick.take.words.length - 1 ? pick.take.words[span.last + 1] : null;

    const start = Math.max(first.start - startPad, prev ? prev.end : 0);
    const end = Math.min(last.end + endPad, next ? next.start : last.end + endPad);

    // Pause rules: gaps inside the span over 1s become internal cuts; under 0.5s stay.
    const internalCuts: { from: number; to: number }[] = [];
    for (let k = span.first; k < span.last; k++) {
      const gap = pick.take.words[k + 1].start - pick.take.words[k].end;
      if (gap > 1.0) {
        internalCuts.push({ from: pick.take.words[k].end + 0.1, to: pick.take.words[k + 1].start - 0.1 });
      }
    }

    chosen.push({ sentenceIndex: si, takeId: pick.take.id, coverage: pick.coverage, start, end, internalCuts });
  });

  // Runs: consecutive sentences chosen from the same take stay one segment.
  const runs: number[][] = [];
  for (const c of chosen) {
    const prev = runs[runs.length - 1];
    const prevChoice = prev ? chosen.find((x) => x.sentenceIndex === prev[prev.length - 1]) : null;
    if (prev && prevChoice && prevChoice.takeId === c.takeId && c.sentenceIndex === prev[prev.length - 1] + 1) {
      prev.push(c.sentenceIndex);
    } else {
      runs.push([c.sentenceIndex]);
    }
  }

  return { chosen, missing, runs };
}
