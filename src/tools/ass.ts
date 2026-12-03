// ASS caption file builder: per-keyword font/colour/italic overrides, which SRT
// cannot express. Any styled word switches editPlanToCommands from the SRT path
// to this one (caption.py --ass burns the file's own styles as-is).

import type { EditPlan } from '../schemas.js';
import { groupWordsIntoCues, type TimedWord } from './srt.js';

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

function styledWordText(w: StyledWord, baseFont: string, primary: string): string {
  const text = assEscape(w.word);
  if (!w.style) return text;
  const on: string[] = [];
  const off: string[] = [];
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

export function buildAss(words: StyledWord[], opts: AssOptions): string {
  const playResX = opts.playResX ?? 720;
  const playResY = opts.playResY ?? 1280;
  const marginV = opts.marginV ?? 380;
  const outline = opts.outlineColor ?? '#000000';
  const cues = groupWordsIntoCues(words as TimedWord[] as StyledWord[]);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Base,${assEscape(opts.baseFont)},${opts.size},${hexToAss(opts.primaryColor)},${hexToAss(opts.primaryColor)},${hexToAss(outline)},&H80000000,-1,0,0,0,100,100,0,0,1,2,0,2,40,40,${marginV},1`,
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

  const lines = cues.map((cue) => {
    const start = assTime(cue[0].start);
    const end = assTime(cue[cue.length - 1].end);
    const text = entranceTag + cue.map((w) => styledWordText(w, opts.baseFont, opts.primaryColor)).join(' ');
    return `Dialogue: 0,${start},${end},Base,,0,0,0,,${text}`;
  });

  return [...header, ...lines, ''].join('\r\n');
}
