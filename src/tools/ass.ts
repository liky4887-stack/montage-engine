// ASS caption file builder: per-keyword font/colour/italic overrides, which SRT
// cannot express. Any styled word switches editPlanToCommands from the SRT path
// to this one (caption.py --ass burns the file's own styles as-is).

import type { EditPlan } from '../schemas.js';
import { groupWordsIntoCues, groupWordsIntoCuesPhrased, type TimedWord } from './srt.js';

type StyledWord = EditPlan['captions']['words'][number];

export type AssOptions = {
  baseFont: string; // e.g. Montserrat
  size: number; // e.g. 64
  primaryColor: string; // '#RRGGBB', caption body colour
  outlineColor?: string; // default '#000000'
  marginV?: number; // distance from bottom edge in 1280-height units; ~380 puts text at ~60% height
  playResX?: number; // default 720
  playResY?: number; // default 1280
  // Word-group entrance animation, measured from the reference video
  // (2026-12-04): instant appear (no fade), scale ~93% -> 100% over
  // ~0.2-0.25s, monotonic ease, no overshoot or bounce.
  entrance?: {
    fromScale?: number; // percent, default 93
    settleMs?: number; // default 220
    accel?: number; // ASS \t accel, <1 = fast-start ease-out; default 0.7
  };
  // Caption layout. 'single' keeps every cue on one line. 'stacked' matches
  // the reference video's look: body words on their own line(s) and each
  // styled keyword on its own line at keywordScale x body size (measured:
  // the red serif keyword is 2-3x the body size and dominates the block).
  layout?: 'single' | 'stacked'; // default 'single'
  keywordScale?: number; // stacked mode keyword size multiplier; default 2.4
  grouping?: 'fixed' | 'phrased'; // cue grouping; default 'phrased' (2026-12-04 owner feedback)
  // Word-level highlight following the speech (owner requirement 2026-12-04).
  // 'clip' is the RTL-safe implementation; it needs per-word pixel widths
  // measured with the real caption font (driver supplies AssWord.widthPx and
  // spacePx) and falls back to a plain bright line without them.
  // Word-level highlight following the speech (owner requirement 2026-12-04).
  // 'clip' is the RTL-safe implementation; it needs per-word pixel widths
  // measured with the real caption font (driver supplies AssWord.widthPx and
  // spacePx) and falls back to a plain bright line without them.
  // 'appear' (owner 2026-12-04 1:49 AM): no dim base line - each word pops
  // into existence at its spoken start, at its final position in the
  // centred line (per-word \pos events; needs widthPx + spacePx like
  // 'clip'). A styled keyword appears as a normal word first, then the red
  // label sweeps over it right-to-left (animated \clip wipe) at the SAME
  // size as the body words.
  highlight?: 'clip' | 'appear'; // default: no word highlight
  keywordHighlightDelayMs?: number; // appear mode: normal word -> red label delay; default 250
  keywordWipeMs?: number; // appear mode: label right-to-left sweep duration; default 250
  secondaryColor?: string; // unspoken word colour; default '#909090'
  spacePx?: number; // inter-word space width in PlayRes pixels, same font+size
  // Red label behind each keyword (owner style images 2026-12-04: emphasized
  // phrase sits on a rough-edged red brush label, text cream on top). Drawn
  // as a \\p1 vector underlay in the label colour, sized from the keyword's
  // widthPx (measured at the keyword size) plus padding; skipped without it.
  keywordLabel?: { color: string; padX?: number }; // e.g. { color: '#C4412F' }
  // Active-word pop (idea from the peakcut review, RESEARCH.md section C;
  // original implementation): while a word is being spoken it renders at
  // activeWordPopPct percent of its size, then settles back. Positions are
  // computed once from the unscaled widths, so neighbours never move. Off by
  // default (undefined): it changes the look, so a project opts in.
  activeWordPopPct?: number; // e.g. 115; appear mode only, needs widthPx
  // E1 (RESEARCH-DEEP.md): BBC readability floor, ~0.3s minimum per word on
  // screen. Words shorter than wordFloorMs are collected into
  // report.wordFloorViolations. The caption text is never changed silently -
  // merging short words into a neighbour needs the owner's approval, so the
  // driver reports violations and asks. 0 disables the check.
  wordFloorMs?: number; // default 300
  report?: AssBuildReport;
  // E6 (RESEARCH-DEEP.md): hold the final page on screen after the last word
  // so the payoff lands (2-5s typical). Off by default (0): holding text over
  // silence breaks the nothing-over-silence default, so it is set per
  // project, never assumed.
  holdLastPageMs?: number;
  // E7 (RESEARCH-DEEP.md): first-frame hook check (S1: the first frame must
  // already carry the words; S10: cut to the first word). When report is
  // passed, report.hookCheck flags a first word starting later than
  // hookMaxLeadInSec. Report-only: trimming the lead-in changes his video.
  hookMaxLeadInSec?: number; // default 0.3
  // E5 (RESEARCH-DEEP.md, S2 "counting as momentum"): optional progress/count
  // overlay, top-left, small, for counting formats ("3/10"). Off by default;
  // only a format that counts should turn it on.
  progress?: { total: number; everySec?: number; format?: (i: number, total: number) => string };
};

export type WordFloorViolation = { word: string; start: number; end: number; durationMs: number };

// Out-param bag a driver passes to buildAss to receive validation findings.
export type AssBuildReport = {
  wordFloorViolations?: WordFloorViolation[];
  hookCheck?: { firstWordStartSec: number | null; leadInOk: boolean; maxLeadInSec: number };
};

// Words whose on-screen time is under the readability floor. Duration is
// measured from the word's own timing (appear mode shows each word exactly
// that long). floorMs <= 0 disables the check.
export function wordFloorViolations(
  words: Array<{ word: string; start: number; end: number }>,
  floorMs = 300
): WordFloorViolation[] {
  if (floorMs <= 0) return [];
  return words
    .map((w) => ({ word: w.word, start: w.start, end: w.end, durationMs: Math.round((w.end - w.start) * 1000) }))
    .filter((v) => v.durationMs < floorMs);
}

// depthPx: ink depth below the baseline, measured with the caption font.
// Supplied per word so 'appear' mode can hold every baseline on one line
// (an2 anchors the ink box bottom, which varies with descenders).
export type AssWord = StyledWord & { widthPx?: number; depthPx?: number; estimated?: boolean };

// The reference style as engine defaults (owner, 2026-12-04): white body
// text (owner dropped the cream #F6DEBE the same day - professional/broadcast
// captions are white, RESEARCH-DEEP.md section 5; the red keyword label
// stays), ~25% up from the bottom, phrase grouping, and - per the owner's
// 1:49-1:50 AM corrections - words appearing one by one as spoken (no dim
// base line), no scale/pop animation anywhere, and keywords shown first as
// normal words, then covered by the red label in a right-to-left sweep at
// body size. The older stacked/clip modes stay available but are no longer
// the default.
export const REFERENCE_CAPTION_STYLE: Partial<AssOptions> = {
  size: 68,
  marginV: 320,
  primaryColor: '#FFFFFF',
  highlight: 'appear',
  grouping: 'phrased',
};

// ASS colours are &HBBGGRR (blue-green-red, hex).
export function hexToAss(hex: string): string {
  const r = hex.slice(1, 3);
  const g = hex.slice(3, 5);
  const b = hex.slice(5, 7);
  return `&H${b}${g}${r}`;
}

function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const rem = cs % 100;
  return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${rem.toString().padStart(2, '0')}`;
}

// Braces and backslashes are ASS control characters. cleanString already bans
// backslashes; braces are stripped here as a second line of defence.
function assEscape(text: string): string {
  return text.replace(/[{}\\]/g, '');
}

function styledWordText(
  w: StyledWord,
  baseFont: string,
  primary: string,
  sizeOn?: number, // \fs override while the keyword is shown (stacked layout)
  sizeOff?: number // \fs to restore after it
): string {
  const text = assEscape(w.word);
  if (!w.style) return text;
  const on: string[] = [];
  const off: string[] = [];
  if (sizeOn !== undefined) on.push(`\\fs${sizeOn}`);
  if (sizeOff !== undefined) off.push(`\\fs${sizeOff}`);
  if (w.style.font) {
    on.push(`\\fn${assEscape(w.style.font)}`);
    off.push(`\\fn${assEscape(baseFont)}`);
  }
  if (w.style.italic) {
    on.push('\\i1');
    off.push('\\i0');
  }
  if (w.style.color) {
    on.push(`\\1c${hexToAss(w.style.color)}`);
    off.push(`\\1c${hexToAss(primary)}`);
  }
  return `{${on.join('')}}${text}{${off.join('')}}`;
}

export function hasStyledWords(words: StyledWord[]): boolean {
  return words.some((w) => w.style && (w.style.font || w.style.color || w.style.italic));
}

// Arabic/Hebrew ranges. Used to pick the RTL emission path below.
const RTL_RE = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;

// libass quirk (measured 2026-12-04 against the vendored ffmpeg/libass): a
// mid-line override tag (\fn, \\1c, \i) splits the line into shaping runs.
// libass still lays the RUNS out right-to-left, but words inside a multi-word
// run are emitted in logical order, so "lama fa'alt <kw>dhunub</kw>
// al-khalawat" displays with the pre-keyword pair unswapped. Workaround: for
// RTL cues containing styled words, emit each plain run with its words
// pre-reversed; the run-level RTL layout then yields the correct visual
// order. Unstyled RTL cues shape correctly and are left untouched. If libass
// fixes run-internal bidi, this path must be reverted (it will double-reverse).
function rtlCueText(cue: StyledWord[], baseFont: string, primary: string): string {
  const tokens: string[] = [];
  let plain: string[] = [];
  const flush = () => {
    if (plain.length) {
      tokens.push(plain.reverse().join(' '));
      plain = [];
    }
  };
  for (const w of cue) {
    if (w.style && (w.style.font || w.style.color || w.style.italic)) {
      flush();
      tokens.push(styledWordText(w, baseFont, primary));
    } else {
      plain.push(assEscape(w.word));
    }
  }
  flush();
  return tokens.join(' ');
}

// Stacked layout events: one Dialogue for the body line(s) plus one Dialogue
// per styled keyword, stacked vertically via each event's MarginV field. The
// keyword gets its own pop entrance (75% -> 100% over 260ms, owner asked for
// more caption animation 2026-12-04) while the body keeps the measured
// 93% -> 100% / 220ms settle. Two bidi wins for RTL text: body lines carry no
// override tags, so libass shapes them correctly with no pre-reversal, and
// each keyword event is a single word, which cannot misorder.
const KEYWORD_POP = { fromScale: 75, settleMs: 260, accel: 0.6 };

function stackedEvents(cue: StyledWord[], opts: AssOptions, marginV: number, entranceTag: string, cueEndSec?: number): string[] {
  const playResX = opts.playResX ?? 720;
  const playResY = opts.playResY ?? 1280;
  const start = assTime(cue[0].start);
  const end = assTime(Math.min(cue[cue.length - 1].end, cueEndSec ?? Infinity));
  const kwSize = Math.round(opts.size * (opts.keywordScale ?? 2.4));
  const kwLineH = Math.round(kwSize * 1.35);
  const kwEntrance = `{\\fscx${KEYWORD_POP.fromScale}\\fscy${KEYWORD_POP.fromScale}\\t(0,${KEYWORD_POP.settleMs},${KEYWORD_POP.accel},\\fscx100\\fscy100)}`;

  const plain = cue.filter((w) => !(w.style && (w.style.font || w.style.color || w.style.italic)));
  const kws = cue.filter((w) => w.style && (w.style.font || w.style.color || w.style.italic));

  const events: string[] = [];
  if (plain.length) {
    const bodyMv = marginV + kws.length * kwLineH;
    const plainText = plain.map((w) => assEscape(w.word)).join(' ');
    const widthsReady =
      opts.highlight === 'clip' &&
      opts.spacePx !== undefined &&
      plain.every((w) => (w as AssWord).widthPx !== undefined);
    if (widthsReady) {
      // Clip-reveal highlight (RTL-safe, replaces \k which libass laid out
      // left-to-right per tag-delimited run, reversing Arabic cues). Every
      // event carries the identical full line, so all layers share one
      // layout; the clip rectangle only reveals. Word 0 is RIGHTMOST; the
      // reveal for word i covers words 0..i and starts when word i is spoken.
      const dim = hexToAss(opts.secondaryColor ?? '#909090');
      const bright = hexToAss(opts.primaryColor);
      const space = opts.spacePx ?? 0;
      const total =
        plain.reduce((s, w) => s + ((w as AssWord).widthPx ?? 0), 0) +
        space * (plain.length - 1);
      const rightEdge = playResX / 2 + total / 2;
      const leftEdges: number[] = [];
      let cursor = rightEdge;
      for (const w of plain) {
        cursor -= (w as AssWord).widthPx ?? 0;
        leftEdges.push(cursor);
        cursor -= space;
      }
      events.push(
        `Dialogue: 0,${start},${end},Base,,0,0,${bodyMv},,{\\1c${dim}}${entranceTag}${plainText}`
      );
      plain.forEach((w, i) => {
        const x1 = Math.max(0, Math.round(leftEdges[i] - space / 2));
        const x2 = Math.min(playResX, Math.round(rightEdge + space / 2));
        events.push(
          `Dialogue: 0,${assTime(w.start)},${end},Base,,0,0,${bodyMv},,{\\1c${bright}\\clip(${x1},0,${x2},${playResY})}${entranceTag}${plainText}`
        );
      });
    } else {
      events.push(`Dialogue: 0,${start},${end},Base,,0,0,${bodyMv},,${entranceTag}${plainText}`);
    }
  }
  kws.forEach((w, i) => {
    // the keyword pops when its word is spoken, then holds to the cue end
    const kwStart = assTime(w.start);
    const mv = marginV + (kws.length - 1 - i) * kwLineH;
    const text = kwEntrance + styledWordText(w, opts.baseFont, opts.primaryColor, kwSize, opts.size);
    const kwStyle = opts.keywordLabel ? 'Keyword' : 'Base';
    events.push(`Dialogue: 0,${kwStart},${end},${kwStyle},,0,0,${mv},,${text}`);
  });
  return events;
}


// One word's base events. Without activeWordPopPct: a single event for the
// whole page. With it: a scaled event while the word is spoken, then the
// normal one - same anchor point, so the growth never pushes a neighbour.
function popEvents(
  w: StyledWord,
  cx: number,
  y: number,
  end: string,
  wordText: string,
  opts: AssOptions
): string[] {
  const pct = opts.activeWordPopPct;
  if (!pct || pct === 100 || w.end >= Number.MAX_SAFE_INTEGER) {
    return [`Dialogue: 0,${assTime(w.start)},${end},Base,,0,0,0,,{\\an2\\pos(${cx},${y})}${wordText}`];
  }
  const endSec = end;
  // end is a formatted ASS time of the page end; pop only while spoken
  const spokenEnd = w.end;
  const pageEndSec = assTimeToSec(endSec);
  if (!(spokenEnd > w.start) || spokenEnd >= pageEndSec) {
    return [`Dialogue: 0,${assTime(w.start)},${end},Base,,0,0,0,,{\\an2\\pos(${cx},${y})}${wordText}`];
  }
  return [
    `Dialogue: 0,${assTime(w.start)},${assTime(spokenEnd)},Base,,0,0,0,,{\\an2\\pos(${cx},${y})\\fscx${pct}\\fscy${pct}}${wordText}`,
    `Dialogue: 0,${assTime(spokenEnd)},${end},Base,,0,0,0,,{\\an2\\pos(${cx},${y})}${wordText}`,
  ];
}

function assTimeToSec(t: string): number {
  const m = t.match(/(\d+):(\d\d):(\d\d)\.(\d\d)/);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 100;
}

// 'appear' highlight: one Dialogue per word, positioned absolutely so words
// pop in place (RTL: word 0 rightmost, the line grows leftward). No dim
// base, no scale tags. A keyword word gets a second event on the Keyword
// style (BorderStyle-3 red label, body size) whose animated \clip sweeps
// the label in right-to-left over the still-visible base word.
function appearEvents(cue: StyledWord[], opts: AssOptions, marginV: number, cueEndSec?: number): string[] {
  const playResX = opts.playResX ?? 720;
  const playResY = opts.playResY ?? 1280;
  const end = assTime(Math.min(cue[cue.length - 1].end, cueEndSec ?? Infinity));
  const widthsReady =
    opts.spacePx !== undefined && cue.every((w) => (w as AssWord).widthPx !== undefined);
  if (!widthsReady) {
    const text = cue.map((w) => styledWordText(w, opts.baseFont, opts.primaryColor)).join(' ');
    return [`Dialogue: 0,${assTime(cue[0].start)},${end},Base,,0,0,${marginV},,${text}`];
  }
  const space = opts.spacePx ?? 0;
  const delay = (opts.keywordHighlightDelayMs ?? 250) / 1000;
  const wipeMs = opts.keywordWipeMs ?? 250;
  const baseY = playResY - marginV;
  const total =
    cue.reduce((s, w) => s + ((w as AssWord).widthPx ?? 0), 0) + space * (cue.length - 1);
  const rightEdge = playResX / 2 + total / 2;
  const events: string[] = [];
  let cursor = rightEdge;
  for (const w of cue) {
    const width = (w as AssWord).widthPx ?? 0;
    const left = cursor - width;
    const cx = Math.round((cursor + left) / 2);
    const y = Math.round(baseY + ((w as AssWord).depthPx ?? 0));
    // estimated-timing words never get the keyword label (RESEARCH.md B4)
    const isKeyword =
      opts.keywordLabel &&
      w.style &&
      (w.style.font || w.style.color || w.style.italic) &&
      !(w as AssWord).estimated;
    const wordText = isKeyword
      ? assEscape(w.word)
      : styledWordText(w, opts.baseFont, opts.primaryColor);
    events.push(...popEvents(w, cx, y, end, wordText, opts));
    if (isKeyword) {
      const r = Math.min(playResX, Math.round(cursor + space / 2));
      const l = Math.max(0, Math.round(left - space / 2));
      events.push(
        `Dialogue: 1,${assTime(w.start + delay)},${end},Keyword,,0,0,0,,{\\an2\\pos(${cx},${y})\\clip(${r - 1},0,${r},${playResY})\\t(0,${wipeMs},\\clip(${l},0,${r},${playResY}))}${assEscape(w.word)}`
      );
    }
    cursor = left - space;
  }
  return events;
}

export function buildAss(words: StyledWord[], opts: AssOptions): string {
  const floorMs = opts.wordFloorMs ?? 300;
  if (opts.report && floorMs > 0) opts.report.wordFloorViolations = wordFloorViolations(words, floorMs);
  if (opts.report) {
    const firstStart = words.length > 0 ? Math.min(...words.map((w) => w.start)) : null;
    const maxLead = opts.hookMaxLeadInSec ?? 0.3;
    opts.report.hookCheck = {
      firstWordStartSec: firstStart,
      leadInOk: firstStart === null ? true : firstStart <= maxLead,
      maxLeadInSec: maxLead,
    };
  }
  const playResX = opts.playResX ?? 720;
  const playResY = opts.playResY ?? 1280;
  const marginV = opts.marginV ?? 380;
  const outline = opts.outlineColor ?? '#000000';
  const grouping = opts.grouping ?? 'phrased';
  const cues =
    grouping === 'phrased'
      ? groupWordsIntoCuesPhrased(words as TimedWord[] as StyledWord[])
      : groupWordsIntoCues(words as TimedWord[] as StyledWord[]);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Base,${assEscape(opts.baseFont)},${opts.size},${hexToAss(opts.primaryColor)},${hexToAss(opts.highlight ? opts.secondaryColor ?? '#909090' : opts.primaryColor)},${hexToAss(outline)},&H80000000,-1,0,0,0,100,100,0,0,1,2,0,2,40,40,${marginV},1`,
    // Keyword style: BorderStyle 3 draws an opaque box behind the text in
    // OutlineColour (the red label from the owner's style images). libass
    // auto-sizes the box to the text; Outline sets the padding. This is the
    // reliable fallback after \p1 vector labels anchored unpredictably in
    // this libass build (measured 2026-12-04).
    ...(opts.keywordLabel
      ? [
          `Style: Keyword,${assEscape(opts.baseFont)},${opts.size},${hexToAss(opts.primaryColor)},${hexToAss(opts.primaryColor)},${hexToAss(opts.keywordLabel.color)},&H80000000,-1,0,0,0,100,100,0,0,3,${Math.round((opts.keywordLabel.padX ?? 36) / 2)},0,2,40,40,${marginV},1`,
        ]
      : []),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  // entrance animation is opt-in (owner 2026-12-04 1:49 AM: no pumping).
  const entrance = opts.entrance ?? {};
  const fromScale = entrance.fromScale ?? 100;
  const settleMs = entrance.settleMs ?? 220;
  const accel = entrance.accel ?? 0.7;
  const entranceTag =
    fromScale === 100
      ? ''
      : `{\\fscx${fromScale}\\fscy${fromScale}\\t(0,${settleMs},${accel},\\fscx100\\fscy100)}`;

  const stacked = (opts.layout ?? 'single') === 'stacked';
  const lines = cues.flatMap((cue, cueIndex) => {
    const cueWords = cue as StyledWord[];
    // Pagination v2: a page never outlives the next page's first word, so
    // pages can never overlap even when the source timings do.
    const nextStart = (cues[cueIndex + 1] as StyledWord[] | undefined)?.[0]?.start;
    let cueEndSec = Math.min(cueWords[cueWords.length - 1].end, nextStart ?? Infinity);
    // E6: only the final page may be held past its last word, and only when
    // the project explicitly asks (holdLastPageMs).
    if (cueIndex === cues.length - 1 && (opts.holdLastPageMs ?? 0) > 0) {
      cueEndSec += (opts.holdLastPageMs ?? 0) / 1000;
    }
    if (opts.highlight === 'appear') return appearEvents(cueWords, opts, marginV, cueEndSec);
    if (stacked) return stackedEvents(cueWords, opts, marginV, entranceTag, cueEndSec);
    const start = assTime(cue[0].start);
    const end = assTime(cueEndSec);
    const hasStyled = cueWords.some((w) => w.style && (w.style.font || w.style.color || w.style.italic));
    const body =
      hasStyled && cueWords.some((w) => RTL_RE.test(w.word))
        ? rtlCueText(cueWords, opts.baseFont, opts.primaryColor)
        : cueWords.map((w) => styledWordText(w, opts.baseFont, opts.primaryColor)).join(' ');
    const text = entranceTag + body;
    return [`Dialogue: 0,${start},${end},Base,,0,0,0,,${text}`];
  });

  // E5: progress/count overlay (opt-in). Small top-left counter stepping
  // every everySec seconds from 1 to total across the captioned duration.
  if (opts.progress && opts.progress.total > 0 && cues.length > 0) {
    const every = opts.progress.everySec ?? 5;
    const fmt = opts.progress.format ?? ((i: number, total: number) => `${i}/${total}`);
    const lastCue = cues[cues.length - 1] as StyledWord[];
    const duration = lastCue[lastCue.length - 1].end + (opts.holdLastPageMs ?? 0) / 1000;
    const size = Math.max(18, Math.round(opts.size * 0.55));
    const style = `Style: Progress,${assEscape(opts.baseFont)},${size},${hexToAss(opts.primaryColor)},${hexToAss(opts.primaryColor)},${hexToAss(outline)},&H80000000,-1,0,0,0,100,100,0,0,1,2,0,7,40,40,40,1`;
    header.splice(header.indexOf('[Events]'), 0, style);
    for (let t = 0, i = 1; t < duration && i <= opts.progress.total; t += every, i++) {
      const endT = Math.min(t + every, duration);
      lines.push(`Dialogue: 2,${assTime(t)},${assTime(endT)},Progress,,0,0,0,,${assEscape(fmt(i, opts.progress.total))}`);
    }
  }

  return [...header, ...lines, ''].join('\r\n');
}
