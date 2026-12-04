// #4 (RESEARCH.md B4): keyword emphasis discipline - 3-5 emphasized words
// per 30 seconds, at least 2s apart, never on estimated-timing words.
//
// Meaning is not the engine's job: the caller (owner or an upstream model)
// supplies candidate indices, the words that deserve emphasis by meaning.
// This picker enforces the discipline around that choice. It never adds
// candidates of its own and never picks an estimated word.

export type KeywordPickOptions = {
  minPerWindow?: number; // target minimum per window (informational), default 3
  maxPerWindow?: number; // hard cap per window, default 5
  windowSec?: number; // default 30
  minGapSec?: number; // minimum spacing between picks, default 2
};

export type KeywordPickResult = {
  picked: number[]; // candidate indices that survived, ascending
  dropped: { index: number; reason: 'estimated' | 'too-close' | 'window-full' }[];
  // Windows (by word start time) that ended under the target minimum. Listed,
  // not auto-filled: inventing emphasis would change the owner's words.
  underfilledWindows: { windowStartSec: number; picked: number; target: number }[];
};

export function pickKeywords(
  words: Array<{ start: number; estimated?: boolean }>,
  candidates: number[],
  opts: KeywordPickOptions = {}
): KeywordPickResult {
  const minPerWindow = opts.minPerWindow ?? 3;
  const maxPerWindow = opts.maxPerWindow ?? 5;
  const windowSec = opts.windowSec ?? 30;
  const minGapSec = opts.minGapSec ?? 2;

  const picked: number[] = [];
  const dropped: KeywordPickResult['dropped'] = [];
  let lastPickedStart = -Infinity;

  const ordered = [...new Set(candidates)]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < words.length)
    .sort((a, b) => words[a].start - words[b].start || a - b);

  for (const i of ordered) {
    const w = words[i];
    if (w.estimated) {
      dropped.push({ index: i, reason: 'estimated' });
      continue;
    }
    if (w.start - lastPickedStart < minGapSec) {
      dropped.push({ index: i, reason: 'too-close' });
      continue;
    }
    const windowStart = Math.floor(w.start / windowSec) * windowSec;
    const inWindow = picked.filter((p) => words[p].start >= windowStart && words[p].start < windowStart + windowSec);
    if (inWindow.length >= maxPerWindow) {
      dropped.push({ index: i, reason: 'window-full' });
      continue;
    }
    picked.push(i);
    lastPickedStart = w.start;
  }

  const underfilledWindows: KeywordPickResult['underfilledWindows'] = [];
  if (words.length > 0 && minPerWindow > 0) {
    const lastStart = Math.max(...words.map((w) => w.start));
    for (let ws = 0; ws <= lastStart; ws += windowSec) {
      const n = picked.filter((p) => words[p].start >= ws && words[p].start < ws + windowSec).length;
      if (n > 0 && n < minPerWindow) underfilledWindows.push({ windowStartSec: ws, picked: n, target: minPerWindow });
    }
  }

  return { picked, dropped, underfilledWindows };
}
