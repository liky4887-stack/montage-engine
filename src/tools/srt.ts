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

export function wordsToSrt(words: TimedWord[]): string {
  const cues = groupWordsIntoCues(words);
  return cues
    .map((cue, i) => {
      const start = cue[0].start;
      const end = cue[cue.length - 1].end;
      const text = cue.map((w) => w.word).join(' ');
      return `${i + 1}\n${srtTime(start)} --> ${srtTime(end)}\n${text}\n`;
    })
    .join('\n');
}
