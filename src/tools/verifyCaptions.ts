// Mandatory pre-delivery verification (owner rule 2026-12-04, after video 4:
// "no wrong words, ever again"). Before any render leaves for the owner, the
// caption words are checked against the audio two independent ways:
//   1. FastConformer Arabic ASR (tools/arabicAsr.ts) transcribes the audio on
//      its own - the captions must match what the model actually hears.
//   2. stable-ts forced alignment (tools/align.ts) places the caption words
//      on the audio - words it cannot place confidently are estimates.
// Every caption word also gets a timing-drift figure (caption vs alignment).
// Any mismatch, estimate, or excess drift BLOCKS delivery: the driver must
// call assertDeliveryReady and list the blocks for the owner. The owner's
// confirmation of specific words is recorded (opts.ownerApproved with
// evidence) so confirmed words stop blocking but stay listed as approved.

import { transcribeArabic } from './arabicAsr.js';
import { alignTranscript } from './align.js';

export type VerifyWord = { word: string; start: number; end: number; estimated?: boolean };

export type WordBlock = {
  word: string;
  index: number;
  reasons: string[]; // e.g. 'asr-mismatch', 'alignment-estimated', 'drift>250ms'
  heardAs?: string; // what the ASR heard instead, when it heard something
  driftMs?: number;
  approvedByOwner?: string; // evidence note when the owner confirmed this word
};

export type DriftEntry = { word: string; index: number; driftMs: number };

export type VerifyReport = {
  pass: boolean;
  captionWords: number;
  asrWords: number;
  blocks: WordBlock[];
  drift: DriftEntry[];
  asrText: string;
  alignmentWarnings: string[];
  credit: string; // CC-BY-4.0 NVIDIA credit from the ASR tool - keep in reports
};

// Arabic normalization for comparison ONLY (the captions themselves are
// never altered): strip diacritics/tatweel, unify alef and ya forms.
export function normalizeArabic(text: string): string {
  return text
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[،.!?؟:;«»"'\-]/g, '')
    .trim();
}

// Longest-common-subsequence match between caption words and ASR words
// (normalized). Returns for each caption index the ASR index or -1.
export function matchSequences(caption: string[], asr: string[]): number[] {
  const n = caption.length;
  const m = asr.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i][j] = caption[i] === asr[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = new Array(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (caption[i] === asr[j]) {
      out[i] = j;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

// What the ASR heard nearest a caption word's time, for the "heardAs" note.
export function nearestAsrWord(
  word: VerifyWord,
  asrWords: VerifyWord[],
  toleranceSec: number
): VerifyWord | null {
  let best: VerifyWord | null = null;
  let bestDist = Infinity;
  for (const a of asrWords) {
    const d = Math.abs(a.start - word.start);
    if (d < bestDist) {
      bestDist = d;
      best = a;
    }
  }
  return best && bestDist <= toleranceSec ? best : null;
}

// The pure comparison core: caption words vs ASR words vs aligned words.
export function compareCaptionWords(
  caption: VerifyWord[],
  asrWords: VerifyWord[],
  aligned: VerifyWord[],
  opts: {
    maxDriftMs?: number;
    asrTimeToleranceSec?: number;
    ownerApproved?: { words: string[]; evidence: string };
  } = {}
): { blocks: WordBlock[]; drift: DriftEntry[] } {
  const { maxDriftMs = 250, asrTimeToleranceSec = 0.6, ownerApproved } = opts;
  const approved = new Set((ownerApproved?.words ?? []).map(normalizeArabic));
  const normCaption = caption.map((w) => normalizeArabic(w.word));
  const normAsr = asrWords.map((w) => normalizeArabic(w.word));
  const match = matchSequences(normCaption, normAsr);
  const blocks: WordBlock[] = [];
  const drift: DriftEntry[] = [];

  for (let i = 0; i < caption.length; i++) {
    const w = caption[i];
    const reasons: string[] = [];
    let heardAs: string | undefined;
    let driftMs: number | undefined;

    // 1. ASR corroboration
    const j = match[i];
    if (j === -1) {
      const near = nearestAsrWord(w, asrWords, asrTimeToleranceSec);
      reasons.push('asr-mismatch');
      if (near) heardAs = near.word;
    } else if (Math.abs(asrWords[j].start - w.start) > asrTimeToleranceSec) {
      reasons.push('asr-time-off');
      heardAs = asrWords[j].word;
    }

    // 2. alignment estimate (same index: alignment runs on the caption text)
    const al = aligned[i];
    if (al) {
      if (al.estimated) reasons.push('alignment-estimated');
      driftMs = Math.round((al.start - w.start) * 1000);
      drift.push({ word: w.word, index: i, driftMs });
      if (Math.abs(driftMs) > maxDriftMs) reasons.push(`drift>${maxDriftMs}ms`);
    }

    // 3. upstream estimated flag on the caption word itself
    if (w.estimated && !reasons.includes('alignment-estimated')) reasons.push('caption-estimated');

    if (!reasons.length) continue;
    const block: WordBlock = { word: w.word, index: i, reasons, heardAs, driftMs };
    if (approved.has(normalizeArabic(w.word))) block.approvedByOwner = ownerApproved!.evidence;
    blocks.push(block);
  }
  return { blocks, drift };
}

// pass = no UNAPPROVED blocks. Approved blocks stay listed for the report.
export function verdict(blocks: WordBlock[]): boolean {
  return blocks.every((b) => b.approvedByOwner !== undefined);
}

export async function verifyCaptions(
  audioPath: string,
  captionWords: VerifyWord[],
  opts: {
    model?: string; // whisper model for the alignment pass
    maxDriftMs?: number;
    asrTimeToleranceSec?: number;
    ownerApproved?: { words: string[]; evidence: string };
  } = {}
): Promise<VerifyReport> {
  const text = captionWords.map((w) => w.word).join(' ');
  const [asr, aligned] = await Promise.all([
    transcribeArabic(audioPath),
    alignTranscript(audioPath, text, 'ar', opts.model ?? 'small'),
  ]);
  const { blocks, drift } = compareCaptionWords(captionWords, asr.words, aligned.words, opts);
  return {
    pass: verdict(blocks),
    captionWords: captionWords.length,
    asrWords: asr.words.length,
    blocks,
    drift,
    asrText: asr.text,
    alignmentWarnings: aligned.warnings,
    credit: asr.credit,
  };
}

// The delivery gate: a render driver calls this and refuses to hand the
// video over when it throws. The blocks are in the error so the report to
// the owner lists them verbatim.
export function assertDeliveryReady(report: VerifyReport): void {
  if (report.pass) return;
  const lines = report.blocks
    .filter((b) => !b.approvedByOwner)
    .map(
      (b) =>
        `#${b.index} ${b.word}: ${b.reasons.join(', ')}` +
        (b.heardAs ? ` (heard as: ${b.heardAs})` : '') +
        (b.driftMs !== undefined ? ` (drift ${b.driftMs}ms)` : '')
    );
  throw new Error(
    `Caption verification BLOCKS delivery (${lines.length} unapproved word(s)):\n` + lines.join('\n')
  );
}
