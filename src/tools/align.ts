// Forced alignment of an owner-confirmed transcript to audio, wrapping the
// local stable-ts script (tools/align-skill/align.py; stable-ts is MIT).
// This replaces the aeneas idea: aeneas is AGPL v3 and must not be installed
// or copied (RESEARCH.md section C). Words the aligner places with no
// duration, or reports it could not place, carry estimated: true - they must
// never receive keyword emphasis (RESEARCH.md section B rule 4) and are
// listed in render reports.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { TimedWord } from './srt.js';

const run = promisify(execFile);

export type AlignedWord = TimedWord & { estimated?: boolean };

export type AlignResult = {
  words: AlignedWord[];
  warnings: string[]; // deduplicated stable-ts alignment warnings
};

// Parses align.py's JSON output and applies the engine's estimated-word rule:
// zero/negative-duration words are estimates, whether or not the script
// flagged them (defence in depth - the flag is load-bearing downstream).
export function parseAlignOutput(json: string): AlignResult {
  const raw = JSON.parse(json) as {
    words?: Array<{ word: string; start: number; end: number; estimated?: boolean }>;
    warnings?: string[];
  };
  const words: AlignedWord[] = (raw.words ?? []).map((w) => ({
    word: w.word,
    start: w.start,
    end: w.end,
    ...(w.estimated || w.end <= w.start ? { estimated: true as const } : {}),
  }));
  return { words, warnings: raw.warnings ?? [] };
}

export async function alignTranscript(
  audioPath: string,
  text: string,
  language = 'ar',
  model = 'small'
): Promise<AlignResult> {
  const script = fileURLToPath(new URL('../../tools/align-skill/align.py', import.meta.url));
  const { stdout } = await run(
    'python3',
    [script, audioPath, '--text', text, '--language', language, '--model', model],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  return parseAlignOutput(stdout);
}
