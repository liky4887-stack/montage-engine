// Arabic speech-to-text with word timestamps, wrapping the local
// sherpa-onnx helper (tools/arabic-asr-skill/asr.py; original code, no code
// copied). Model: NVIDIA stt_ar_fastconformer_hybrid_large_pc_v1.0, released
// under CC-BY-4.0 - the credit string below travels with every result and
// must be kept in reports (RESEARCH.md section C, peakcut review 2026-12-04).
// Runtime: sherpa-onnx (Apache-2.0). Free tooling only.
//
// Why this exists: whisper garbles fast Arabic recitation (video 4: 11/30
// words doubtful). This model is purpose-built for Arabic. Words it returns
// still need the same downstream rules: estimated words never get keyword
// emphasis and are listed in reports.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

export const ARABIC_ASR_CREDIT =
  'FastConformer Arabic by NVIDIA (CC-BY-4.0); sherpa-onnx runtime by k2-fsa (Apache-2.0)';
export const ARABIC_ASR_MODEL = 'sherpa-onnx-nemo-fastconformer-ar-int8';
export const ARABIC_ASR_MODEL_URL =
  'https://huggingface.co/madwezza/peakcut-arabic-speech/resolve/3ae1fba562d68ce5299ea32659e5973cf464e034/sherpa-onnx-nemo-fastconformer-ar-int8.tar.bz2';
export const ARABIC_ASR_MODEL_SHA256 =
  '033ac7d886b3a4f04f66f3b8959456d7f4aa28ad4dae9da96a9cc716448efff9';

export type AsrWord = { word: string; start: number; end: number };

export type ArabicAsrResult = {
  text: string;
  words: AsrWord[];
  durationSec: number;
  model: string;
  credit: string;
};

// Where the model lives: MONTAGE_AR_MODEL_DIR wins, then the default cache.
export function resolveModelDir(env: NodeJS.ProcessEnv = process.env): string {
  return (
    env.MONTAGE_AR_MODEL_DIR?.trim() ||
    join(homedir(), '.cache', 'montage-engine', 'asr', ARABIC_ASR_MODEL)
  );
}

// The tool never downloads by itself: no surprises, no spend. It tells the
// operator exactly what to fetch and the fingerprint to check.
export function assertModelPresent(modelDir: string): void {
  const required = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
  const missing = required.filter((f) => !existsSync(join(modelDir, f)));
  if (missing.length) {
    throw new Error(
      `Arabic ASR model incomplete at ${modelDir} (missing: ${missing.join(', ')}). ` +
        `Download ${ARABIC_ASR_MODEL_URL}, verify sha256 ${ARABIC_ASR_MODEL_SHA256}, ` +
        `unpack so ${modelDir} holds the onnx files and tokens.txt.`
    );
  }
}

// Parses asr.py's JSON output. Defence in depth: drops non-finite or
// negative-duration words rather than letting them reach the caption stage.
export function parseAsrOutput(json: string): ArabicAsrResult {
  const raw = JSON.parse(json) as {
    text?: string;
    words?: Array<{ word: string; start: number; end: number }>;
    durationSec?: number;
    model?: string;
    credit?: string;
  };
  const words: AsrWord[] = (raw.words ?? []).filter(
    (w) =>
      typeof w.word === 'string' &&
      w.word.length > 0 &&
      Number.isFinite(w.start) &&
      Number.isFinite(w.end) &&
      w.end > w.start
  );
  return {
    text: raw.text ?? '',
    words,
    durationSec: Number.isFinite(raw.durationSec) ? (raw.durationSec as number) : 0,
    model: raw.model ?? ARABIC_ASR_MODEL,
    credit: raw.credit ?? ARABIC_ASR_CREDIT,
  };
}

export async function transcribeArabic(
  audioPath: string,
  opts: { modelDir?: string; threads?: number } = {}
): Promise<ArabicAsrResult> {
  const modelDir = opts.modelDir ?? resolveModelDir();
  assertModelPresent(modelDir);
  const script = fileURLToPath(new URL('../../tools/arabic-asr-skill/asr.py', import.meta.url));
  const { stdout } = await run(
    'python3',
    [script, audioPath, '--model-dir', modelDir, '--threads', String(opts.threads ?? 4)],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  return parseAsrOutput(stdout);
}
