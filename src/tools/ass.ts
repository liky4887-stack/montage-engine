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
  highlight?: 'clip'; // default: no word highlight
  secondaryColor?: string; // unspoken word colour; default '#909090'
  spacePx?: number; // inter-word space width in PlayRes pixels, same font+size
  // Red label behind each keyword (owner style images 2026-12-04: emphasized
  // phrase sits on a rough-edged red brush label, text cream on top). Drawn
  // as a \\p1 vector underlay in the label colour, sized from the keyword's
  // widthPx (measured at the keyword size) plus padding; skipped without it.
  keywordLabel?: { color: string; padX?: number }; // e.g. { color: '#C4412F' }
};

export type AssWord = StyledWord & { widthPx?: number };

// The reference style as engine defaults (owner, 2026-12-04): stacked
// keyword-hierarchy layout, word-level karaoke highlight, big text centred
// in the viewer's focus (~45-52% of a 1280-high frame), phrase grouping.
export const REFERENCE_CAPTION_STYLE: Partial<AssOptions> = {
  layout: 'stacked',
  keywordScale: 2.2,
  size: 68,
  marginV: 320,
  highlight: 'clip',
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

function stackedEvents(cue: StyledWord[], opts: AssOptions, marginV: number, entranceTag: string): string[] {
  const playResX = opts.playResX ?? 720;
  const playResY = opts.playResY ?? 1280;
  const start = assTime(cue[0].start);
  const end = assTime(cue[cue.length - 1].end);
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
    const kwW = (w as AssWord).widthPx;
    if (opts.keywordLabel && kwW !== undefined) {
      // vector label under the keyword: a cut-corner rectangle (the corner
      // cuts fake the rough brush edge), same pop timing as the keyword.
      // Text bottom sits at playResY - mv; the box extends ~0.15x below the
      // descender and ~1.2x above it.
      const padX = opts.keywordLabel.padX ?? 36;
      const W = Math.round(kwW + padX * 2);
      const H = Math.round(kwSize * 1.35);
      const yb = playResY - mv + Math.round(kwSize * 0.15);
      const cy = yb - H / 2;
      const cx = playResX / 2;
      const c = Math.round(H * 0.12); // corner cut
      const hw = Math.round(W / 2);
      const hh = Math.round(H / 2);
      // Absolute script coordinates: libass treats drawing commands as
      // absolute (a \pos on the event does not translate the path, measured
      // 2026-12-04: the label landed clipped at the left edge). No entrance
      // transform on the label - a scale would pivot at the frame origin.
      const x0 = cx - hw; const x1 = cx + hw;
      const y0 = cy - hh; const y1 = cy + hh;
      const path =
        `m ${x0 + c} ${y0} l ${x1 - c} ${y0} l ${x1} ${y0 + c} ` +
        `l ${x1} ${y1 - c} l ${x1 - c} ${y1} l ${x0 + c} ${y1} ` +
        `l ${x0} ${y1 - c} l ${x0} ${y0 + c} l ${x0 + c} ${y0}`;
      events.push(
        `Dialogue: 0,${kwStart},${end},Base,,0,0,0,,{\\p1\\bord0\\shad0\\1c${hexToAss(opts.keywordLabel.color)}}${path}`
      );
    }
    const text = kwEntrance + styledWordText(w, opts.baseFont, opts.primaryColor, kwSize, opts.size);
    events.push(`Dialogue: 0,${kwStart},${end},Base,,0,0,${mv},,${text}`);
  });
  return events;
}

export function buildAss(words: StyledWord[], opts: AssOptions): string {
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
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  const entrance = opts.entrance ?? {};
  const fromScale = entrance.fromScale ?? 93;
  const settleMs = entrance.settleMs ?? 220;
  const accel = entrance.accel ?? 0.7;
  const entranceTag =
    fromScale === 100
      ? ''
      : `{\\fscx${fromScale}\\fscy${fromScale}\\t(0,${settleMs},${accel},\\fscx100\\fscy100)}`;

  const stacked = (opts.layout ?? 'single') === 'stacked';
  const lines = cues.flatMap((cue) => {
    const cueWords = cue as StyledWord[];
    if (stacked) return stackedEvents(cueWords, opts, marginV, entranceTag);
    const start = assTime(cue[0].start);
    const end = assTime(cue[cue.length - 1].end);
    const hasStyled = cueWords.some((w) => w.style && (w.style.font || w.style.color || w.style.italic));
    const body =
      hasStyled && cueWords.some((w) => RTL_RE.test(w.word))
        ? rtlCueText(cueWords, opts.baseFont, opts.primaryColor)
        : cueWords.map((w) => styledWordText(w, opts.baseFont, opts.primaryColor)).join(' ');
    const text = entranceTag + body;
    return [`Dialogue: 0,${start},${end},Base,,0,0,0,,${text}`];
  });

  return [...header, ...lines, ''].join('\r\n');
}
