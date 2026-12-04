// MrBeast-recipe thumbnails (owner instruction 2026-12-04): face close-up,
// high contrast, 2-4 word text, bright colours, simple background. Wraps
// tools/thumbnail-skill/thumb.py (original code). Free tooling only:
// OpenCV (Apache-2.0), YuNet (MIT, Shiqi Yu / opencv_zoo Apache-2.0),
// Pillow (MIT-CMU), Anton font by Vernon Adams (SIL OFL 1.1).
//
// The Anton font file is NEVER committed to any repo and NEVER
// auto-downloaded here: missing font = error naming the URL and sha256,
// same rule as the ASR model. OFL 1.1 permits use in thumbnails; the font
// binary itself just stays out of git (owner rule: fonts are never
// committed).

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

export const THUMB_CREDIT =
  'YuNet face detector by Shiqi Yu (MIT) via opencv_zoo (Apache-2.0); OpenCV (Apache-2.0); ' +
  'Pillow (MIT-CMU); Anton font by Vernon Adams (SIL OFL 1.1)';
export const THUMB_FONT_URL =
  'https://github.com/google/fonts/raw/main/ofl/anton/Anton-Regular.ttf';
export const THUMB_FONT_NAME = 'Anton-Regular.ttf';
export const THUMB_FONT_LICENSE = 'SIL Open Font License 1.1 (OFL) - use in images allowed; font binary never committed to repos';

const SKILL_DIR = join(fileURLToPath(new URL('.', import.meta.url)), '../../tools/thumbnail-skill');
export const THUMB_SCRIPT = join(SKILL_DIR, 'thumb.py');

export function thumbFontPath(): string {
  return join(homedir(), '.cache', 'montage-engine', 'fonts', THUMB_FONT_NAME);
}

// 2-4 words, 1-2 lines, each line short enough to read at feed size.
// Throws on anything outside the recipe: wrong word count, an over-long
// word, or a line that cannot stay punchy.
export function layoutThumbText(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) {
    throw new Error(`thumbnail text needs 2-4 words, got ${words.length}`);
  }
  if (words.some((w) => w.length > 12)) {
    throw new Error('thumbnail words must stay short (<= 12 chars each)');
  }
  if (words.length === 2) return [words.join(' ')];
  // 3-4 words: split into two balanced lines
  const cut = Math.ceil(words.length / 2);
  return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

// Pick the word to colour (bright yellow): prefer the last word - the
// payoff word - unless the caller names one.
export function pickAccentWord(text: string, explicit?: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (explicit) {
    if (!words.includes(explicit)) throw new Error(`accent word "${explicit}" not in text`);
    return explicit;
  }
  return words[words.length - 1];
}

export type FaceCandidate = {
  t: number;
  faceW: number; // pixels
  faceH: number;
  faceScore: number; // detector confidence 0..1
  loudJumpDb?: number; // loudness jump at this time, if scouted
};

// Rank candidate frames for the thumbnail: big confident faces win, but
// confidence counts twice (squared) so a blurry giant loses to a sharp
// smaller face; a loudness jump (shout/laugh) adds up to +50%.
export function scoreFaceCandidate(c: FaceCandidate): number {
  const area = c.faceW * c.faceH;
  const conf = Math.max(0, Math.min(1, c.faceScore));
  return area * conf * conf * (1 + Math.min(c.loudJumpDb ?? 0, 15) / 30);
}

export function pickThumbnailFrame(candidates: FaceCandidate[]): FaceCandidate {
  if (!candidates.length) throw new Error('no face candidates - pick a frame manually');
  return [...candidates].sort((a, b) => scoreFaceCandidate(b) - scoreFaceCandidate(a))[0];
}

export type ThumbResult = {
  out: string;
  faceFound: boolean;
  cropBox: [number, number, number, number];
  lines: string[];
  credit: string;
};

export type ThumbOptions = {
  video: string;
  timeSec: number;
  text: string; // 2-4 words
  out: string;
  accentWord?: string;
  fontPath?: string; // default ~/.cache/montage-engine/fonts/Anton-Regular.ttf
  yunetModel?: string; // default ~/.cache/montage-engine/reframe/face_detection_yunet_2023mar.onnx
};

export async function renderThumbnail(opts: ThumbOptions): Promise<ThumbResult> {
  const lines = layoutThumbText(opts.text);
  const accent = pickAccentWord(opts.text, opts.accentWord);
  const font = opts.fontPath ?? thumbFontPath();
  if (!existsSync(font)) {
    throw new Error(
      `missing thumbnail font ${THUMB_FONT_NAME} (Anton, ${THUMB_FONT_LICENSE}). ` +
        `Download it yourself from ${THUMB_FONT_URL} into ${font} - it is never auto-downloaded or committed.`
    );
  }
  const model = opts.yunetModel ?? join(homedir(), '.cache', 'montage-engine', 'reframe', 'face_detection_yunet_2023mar.onnx');
  if (!existsSync(model)) {
    throw new Error(`missing YuNet model at ${model} (opencv_zoo, Apache-2.0)`);
  }
  const args = [
    THUMB_SCRIPT,
    '--video', opts.video,
    '--time', String(opts.timeSec),
    '--out', opts.out,
    '--font', font,
    '--model', model,
    '--accent-word', accent,
  ];
  for (const line of lines) args.push('--line', line);
  const { stdout } = await run('python3', args, { maxBuffer: 8 * 1024 * 1024 });
  const r = JSON.parse(stdout);
  return {
    out: r.out,
    faceFound: r.face_found,
    cropBox: r.crop_box,
    lines: r.lines,
    credit: r.credit,
  };
}
