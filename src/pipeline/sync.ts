// Caption-speech sync correction (2026-12-04, owner feedback: "captions come
// very late versus the speech"). Measured on the second-video render: whisper
// word timestamps are unbiased on average (median cue delta +8 ms) but have
// high variance (p90 +442 ms, worst +938 ms late). Snapping each word start
// to the nearest measured speech onset within a bounded window fixes the
// large outliers without touching the well-placed majority.
//
// Onsets are energy onsets measured from the audio itself (short-window RMS
// rising through a noise-relative threshold), computed by the caller. This
// module only shifts times; it never invents words.

export type SyncWord = { word: string; start: number; end: number };

export function snapWordsToOnsets(
  words: SyncWord[],
  onsets: number[],
  maxShiftSec = 0.6
): SyncWord[] {
  if (onsets.length === 0) return words.map((w) => ({ ...w }));
  const sorted = [...onsets].sort((a, b) => a - b);
  const nearest = (t: number): number => {
    let lo = 0;
    let hi = sorted.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    const cand = [sorted[lo], sorted[Math.max(0, lo - 1)]];
    return cand.reduce((best, c) => (Math.abs(c - t) < Math.abs(best - t) ? c : best), cand[0]);
  };
  const out: SyncWord[] = [];
  let prevStart = -Infinity;
  for (const w of words) {
    const on = nearest(w.start);
    const delta = Math.abs(on - w.start) <= maxShiftSec ? on - w.start : 0;
    let start = w.start + delta;
    let end = w.end + delta;
    // keep starts monotonic and end after start
    if (start < prevStart) {
      const fix = prevStart - start;
      start += fix;
      end += fix;
    }
    if (end <= start) end = start + 0.04;
    out.push({ ...w, start, end });
    prevStart = start;
  }
  return out;
}
