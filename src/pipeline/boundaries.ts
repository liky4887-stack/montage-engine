// Boundary snapping ported from claude-shorts (MIT,
// https://github.com/zilliztech/claude-shorts, scripts/snap_boundaries.py,
// vendored in montage-studio under skills/claude-shorts, upstream commit 8d1850911b).
// Whisper word timestamps are the timing source; silences arrive as data so the
// functions stay pure and testable.

export type WordToken = { text: string; start: number; end: number };
export type Silence = { start: number; end: number };

const SENTENCE_END = /[.?!]$/;

export function snapStart(words: WordToken[], proposedStart: number, searchWindow = 1.5): number {
  const candidates = words
    .map((w, i) => ({ i, w }))
    .filter(({ w }) => Math.abs(w.start - proposedStart) <= searchWindow);
  if (candidates.length === 0) return proposedStart;

  const sentenceStarts = candidates.filter(
    ({ i }) => i === 0 || SENTENCE_END.test(words[i - 1].text.trim())
  );
  const pool = sentenceStarts.length > 0 ? sentenceStarts : candidates;
  const best = pool.reduce((a, b) =>
    Math.abs(a.w.start - proposedStart) <= Math.abs(b.w.start - proposedStart) ? a : b
  );
  return best.w.start;
}

export function snapEnd(words: WordToken[], proposedEnd: number, searchWindow = 3.0, padMs = 300): number {
  const pad = padMs / 1000;
  let lastIdx = -1;
  for (let i = 0; i < words.length; i++) {
    if (words[i].end <= proposedEnd + 0.2) lastIdx = i;
  }
  if (lastIdx === -1) return proposedEnd;

  const last = words[lastIdx];
  if (SENTENCE_END.test(last.text.trim())) return last.end + pad;

  for (let i = lastIdx + 1; i < words.length; i++) {
    const w = words[i];
    if (w.start > proposedEnd + searchWindow) break;
    if (SENTENCE_END.test(w.text.trim())) return w.end + pad;
  }

  const near = words.filter((w) => Math.abs(w.end - proposedEnd) <= 1.0);
  if (near.length > 0) {
    const best = near.reduce((a, b) =>
      Math.abs(a.end - proposedEnd) <= Math.abs(b.end - proposedEnd) ? a : b
    );
    return best.end + pad;
  }
  return proposedEnd;
}

export function findNearestSilence(silences: Silence[], target: number, searchWindow = 2.0): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  for (const s of silences) {
    const mid = (s.start + s.end) / 2;
    const dist = Math.abs(mid - target);
    if (dist < searchWindow && dist < bestDist) {
      best = mid;
      bestDist = dist;
    }
  }
  return best;
}

export type SnapOptions = {
  minDuration?: number; // default 5s
  maxDuration?: number; // default 60s
  padMs?: number; // default 300
};

export function snapSegment(
  words: WordToken[],
  silences: Silence[],
  seg: { start: number; end: number },
  videoDuration: number,
  opts: SnapOptions = {}
): { start: number; end: number } {
  const minDur = opts.minDuration ?? 5.0;
  const maxDur = opts.maxDuration ?? 60.0;

  let start = snapStart(words, seg.start);
  let end = snapEnd(words, seg.end, 3.0, opts.padMs ?? 300);

  if (silences.length > 0) {
    const s = findNearestSilence(silences, start, 1.5);
    if (s !== null && s <= start) start = s;
    const e = findNearestSilence(silences, end, 2.0);
    if (e !== null && e >= end - 0.5) end = e;
  }

  start = Math.max(0, start);
  end = Math.min(videoDuration, end);
  if (end - start < minDur) end = Math.min(start + minDur, videoDuration);
  if (end - start > maxDur) end = start + maxDur;

  const r = (n: number) => Math.round(n * 1000) / 1000;
  return { start: r(start), end: r(end) };
}
