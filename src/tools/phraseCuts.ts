// #6 (RESEARCH.md A1): cut on meaning, not on a clock. Given word timings,
// find the points where a cut lands clean: gaps between spoken phrases.
// Analysis only - it proposes cut points, it never cuts.

export type PhraseGap = {
  time: number; // suggested cut point (middle of the gap), seconds
  startSec: number; // gap start = previous word's end
  endSec: number; // gap end = next word's start
  gapSec: number;
};

// Gaps at or above minGapSec are cut candidates. 0.45s matches the
// pagination speech-gap rule (RESEARCH.md B1) so cuts and caption pages
// break at the same places.
export function findPhraseGaps(
  words: Array<{ start: number; end: number }>,
  minGapSec = 0.45
): PhraseGap[] {
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const gaps: PhraseGap[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const gapSec = sorted[i].start - sorted[i - 1].end;
    if (gapSec >= minGapSec) {
      gaps.push({
        time: sorted[i - 1].end + gapSec / 2,
        startSec: sorted[i - 1].end,
        endSec: sorted[i].start,
        gapSec,
      });
    }
  }
  return gaps;
}

// Snaps a wanted cut time to the nearest clean gap within maxSnapSec.
// Returns null when no gap is close enough: better to report than to cut
// mid-word. Never moves the cut by more than maxSnapSec.
export function snapToPhraseGap(wantedSec: number, gaps: PhraseGap[], maxSnapSec = 1): PhraseGap | null {
  let best: PhraseGap | null = null;
  for (const g of gaps) {
    const d = Math.abs(g.time - wantedSec);
    if (d <= maxSnapSec && (best === null || d < Math.abs(best.time - wantedSec))) best = g;
  }
  return best;
}
