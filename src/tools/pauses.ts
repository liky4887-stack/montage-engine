// E2 (RESEARCH-DEEP.md, from S10): pause surgery. Dead air hides between
// thoughts; gaps over ~0.5s usually shorten to ~0.2s, but the pause before
// a line that needs to land (keyword, punchline, number) keeps 0.3-0.6s -
// "a pause before a line is doing work; a pause after one is usually dead".
//
// Analysis only: this tool measures silences and PROPOSES edits. It never
// cuts. Cutting changes the owner's video and stays his call per gap.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type Silence = { start: number; end: number; durationSec: number };

// Parses ffmpeg silencedetect stderr:
//   [silencedetect @ ...] silence_start: 4.06
//   [silencedetect @ ...] silence_end: 4.8 | silence_duration: 0.74
export function parseSilenceDetect(stderr: string): Silence[] {
  const silences: Silence[] = [];
  let pendingStart: number | null = null;
  for (const line of stderr.split('\n')) {
    const s = line.match(/silence_start: ([0-9.]+)/);
    if (s) {
      pendingStart = Number(s[1]);
      continue;
    }
    const e = line.match(/silence_end: ([0-9.]+) \| silence_duration: ([0-9.]+)/);
    if (e && pendingStart !== null) {
      silences.push({ start: pendingStart, end: Number(e[1]), durationSec: Number(e[2]) });
      pendingStart = null;
    }
  }
  return silences;
}

export type PauseAction =
  | { silence: Silence; action: 'shorten'; toSec: number; reason: string }
  | { silence: Silence; action: 'keep'; reason: string }
  | { silence: Silence; action: 'review'; reason: string };

export type PauseSurgeryOptions = {
  minGapSec?: number; // gaps shorter than this are left alone, default 0.5
  shortenToSec?: number; // target length for dead gaps, default 0.2
  keywordStartsSec?: number[]; // starts of keyword/punchline words
  preKeywordWindowSec?: number; // a gap ending this close before a keyword is its setup pause, default 0.7
  keepPreKeywordSec?: number; // setup pauses keep at most this, default 0.6
};

export function planPauseSurgery(silences: Silence[], opts: PauseSurgeryOptions = {}): PauseAction[] {
  const minGap = opts.minGapSec ?? 0.5;
  const shortenTo = opts.shortenToSec ?? 0.2;
  const keywords = opts.keywordStartsSec ?? [];
  const window = opts.preKeywordWindowSec ?? 0.7;
  const keepPre = opts.keepPreKeywordSec ?? 0.6;

  const actions: PauseAction[] = [];
  for (const sil of silences) {
    if (sil.durationSec < minGap) continue;
    const followedByKeyword = keywords.some((k) => k >= sil.end - 0.05 && k - sil.end <= window);
    if (followedByKeyword) {
      if (sil.durationSec <= keepPre) {
        actions.push({ silence: sil, action: 'keep', reason: 'setup pause before a keyword - it does work' });
      } else {
        actions.push({
          silence: sil,
          action: 'shorten',
          toSec: keepPre,
          reason: `setup pause before a keyword but longer than ${keepPre}s - trim to the landing beat`,
        });
      }
    } else {
      actions.push({ silence: sil, action: 'shorten', toSec: shortenTo, reason: 'dead air between thoughts' });
    }
  }
  return actions;
}

// Measures silences in an audio file. noiseDb/minDurSec mirror the
// silencedetect knobs; defaults (-35dB, 0.25s) suit spoken-word clips.
export async function measureSilences(audioPath: string, noiseDb = -35, minDurSec = 0.25): Promise<Silence[]> {
  const det = await run(
    'ffmpeg',
    ['-i', audioPath, '-af', `silencedetect=noise=${noiseDb}dB:d=${minDurSec}`, '-f', 'null', '-'],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  return parseSilenceDetect(det.stderr);
}
