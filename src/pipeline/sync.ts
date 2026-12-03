// Caption-speech sync correction. v1 (nearest-onset snap) collapsed multiple
// words onto the same strong onset (measured 2026-12-04: words 42-46 all
// snapped to 30.012s; median energy step at word starts fell to 3.2 dB, and
// the owner reported rushed/delayed captions). v2 is a constrained snap:
// each onset is consumed at most once, snapped starts stay strictly ordered
// with a minimum gap, and the snap window is tight (0.35 s) so a word with
// no nearby onset keeps its whisper time instead of chasing a distant noise
// spike. Onsets are energy onsets measured from the audio by the caller;
// this module only shifts times, it never invents words.

export type SyncWord = { word: string; start: number; end: number };

const MIN_GAP_SEC = 0.06;

export function snapWordsToOnsets(
  words: SyncWord[],
  onsets: number[],
  maxShiftSec = 0.35
): SyncWord[] {
  const sorted = [...onsets].sort((a, b) => a - b);
  const used = new Array(sorted.length).fill(false);
  const out: SyncWord[] = [];
  let prevStart = -Infinity;
  for (const w of words) {
    const floor = prevStart + MIN_GAP_SEC;
    const lo = w.start - maxShiftSec;
    const hi = w.start + maxShiftSec;
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < sorted.length; i++) {
      const o = sorted[i];
      if (o < Math.max(lo, floor)) continue;
      if (o > hi) break;
      if (used[i]) continue;
      const d = Math.abs(o - w.start);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    let start: number;
    if (best >= 0) {
      used[best] = true;
      start = sorted[best];
    } else {
      start = Math.max(w.start, floor);
    }
    const delta = start - w.start;
    let end = w.end + delta;
    if (end <= start) end = start + 0.04;
    out.push({ ...w, start, end });
    prevStart = start;
  }
  return out;
}
