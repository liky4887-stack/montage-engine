// Words with timings (from the EditPlan captions list, ultimately whisper word
// tokens) become an SRT the vendored caption tool can burn in.

export type TimedWord = { word: string; start: number; end: number };

const MAX_WORDS_PER_CUE = 5;
const MAX_CUE_SECONDS = 2.5;

function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const rem = ms % 1000;
  const pad = (n: number, w: number) => n.toString().padStart(w, '0');
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(rem, 3)}`;
}

export function groupWordsIntoCues(words: TimedWord[]): TimedWord[][] {
  const cues: TimedWord[][] = [];
  let current: TimedWord[] = [];
  for (const word of words) {
    const cueStart = current.length ? current[0].start : word.start;
    const wouldStretch = word.end - cueStart > MAX_CUE_SECONDS;
    if (current.length && (current.length >= MAX_WORDS_PER_CUE || wouldStretch)) {
      cues.push(current);
      current = [];
    }
    current.push(word);
  }
  if (current.length) cues.push(current);
  return cues;
}

export function wordsToSrt(words: TimedWord[], grouping: 'fixed' | 'phrased' = 'phrased'): string {
  const cues = grouping === 'phrased' ? groupWordsIntoCuesPhrased(words) : groupWordsIntoCues(words);
  return cues
    .map((cue, i) => {
      const start = cue[0].start;
      const end = cue[cue.length - 1].end;
      const text = cue.map((w) => w.word).join(' ');
      return `${i + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}\n`;
    })
    .join('\n');
}

// Phrase-aware cue grouping (2026-12-04, owner feedback on the second-video
// render): the fixed 5-word cap split semantic units across cues ("lan
// tudhnib fi" / "al-khalawat") and left single-word cues hanging. Phrased
// grouping breaks at speech pauses and sentence punctuation first, keeps the
// word/duration caps as backstops, then merges lone single-word cues into a
// neighbour that fits.
// Pagination v2 (2026-12-04 study, RESEARCH.md section B): page-break rules
// from professional word-by-word captioning - new page at 4 words OR ~34
// characters OR a speech gap over 450ms, so a page never reads as homework.
export type PhrasedCueOptions = {
  pauseSec?: number; // break at inter-word gaps above this; default 0.45
  maxWords?: number; // hard cap per cue; default 4
  maxChars?: number; // hard cap per cue length incl. spaces; default 34
  maxSec?: number; // hard cap per cue duration; default 2.5
  mergeSlack?: number; // single-word merges may exceed maxSec by this factor; default 1.6
  mergeWordSlack?: number; // single-word merges may exceed maxWords by this; default 1
};

// Sentence/clause-ending punctuation, Arabic and Latin.
const SENTENCE_END_RE = /[.!?…:؟،؛]$/u;

export function groupWordsIntoCuesPhrased(
  words: TimedWord[],
  opts: PhrasedCueOptions = {}
): TimedWord[][] {
  const pauseSec = opts.pauseSec ?? 0.45;
  const maxWords = opts.maxWords ?? 4;
  const maxChars = opts.maxChars ?? 34;
  const maxSec = opts.maxSec ?? MAX_CUE_SECONDS;
  const mergeMaxSec = maxSec * (opts.mergeSlack ?? 1.6);
  const mergeMaxWords = maxWords + (opts.mergeWordSlack ?? 1);
  const cueChars = (cue: TimedWord[]) =>
    cue.reduce((sum, w) => sum + w.word.length, 0) + Math.max(0, cue.length - 1);

  const hard: TimedWord[][] = [];
  // boundaryBefore[i] marks cues CREATED by a pause/punctuation break: the
  // merge pass must not undo those boundaries by reattaching a lone word.
  const boundaryBefore: boolean[] = [];
  let pendingBoundary = false;
  let current: TimedWord[] = [];
  let prev: TimedWord | null = null;
  for (const word of words) {
    const cueStart = current.length ? current[0].start : word.start;
    const gap = prev ? word.start - prev.end : 0;
    const boundary = gap > pauseSec || SENTENCE_END_RE.test(prev?.word ?? '');
    const breaks =
      current.length > 0 &&
      (boundary ||
        current.length >= maxWords ||
        cueChars(current) + 1 + word.word.length > maxChars ||
        word.end - cueStart > maxSec);
    if (breaks) {
      hard.push(current);
      boundaryBefore.push(pendingBoundary);
      pendingBoundary = boundary;
      current = [];
    }
    current.push(word);
    prev = word;
  }
  if (current.length) {
    hard.push(current);
    boundaryBefore.push(pendingBoundary);
  }

  // Single-word cues read as stutters; attach them forward (leading
  // conjunctions belong with what follows) or backward when that fits.
  const cues: TimedWord[][] = [];
  for (let i = 0; i < hard.length; i++) {
    const cue = hard[i];
    if (cue.length === 1 && (i > 0 || i + 1 < hard.length)) {
      const next = hard[i + 1];
      const forward =
        next &&
        !SENTENCE_END_RE.test(cue[0].word) && // the lone word itself ends a sentence
        next[0].start - cue[0].end <= pauseSec &&
        next.length + 1 <= maxWords &&
        cueChars(next) + 1 + cue[0].word.length <= maxChars &&
        next[next.length - 1].end - cue[0].start <= mergeMaxSec;
      if (forward) {
        cues.push([cue[0], ...next]);
        i++;
        continue;
      }
      const prevCue = cues[cues.length - 1];
      const backward =
        prevCue &&
        !boundaryBefore[i] && // a pause/punctuation boundary created this cue
        cue[0].start - prevCue[prevCue.length - 1].end <= pauseSec &&
        prevCue.length + 1 <= mergeMaxWords &&
        cueChars(prevCue) + 1 + cue[0].word.length <= maxChars + 8 && // merge slack on chars
        cue[0].end - prevCue[0].start <= mergeMaxSec;
      if (backward) {
        prevCue.push(cue[0]);
        continue;
      }
    }
    cues.push(cue);
  }
  return cues;
}
