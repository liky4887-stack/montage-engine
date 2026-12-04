// E8 (RESEARCH-DEEP.md): average shot length (ASL) measurement for reference
// videos, so pacing decisions are measured, not eyeballed (S4: "count shots
// rather than judging by feel"; MrBeast cut-rate counts 38/min in 2023 vs
// 23/min in 2024 came from the same kind of measurement). Read-only: runs
// ffmpeg's scene detector and ffprobe, writes nothing.
//
// Caveat recorded from the study: scene detection thresholds miss cuts
// between similar shots and can flag flashes/fast camera moves as cuts, so
// the cut list should be eyeballed against the picture before it is quoted.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type ShotLengthResult = {
  durationSec: number;
  cutTimes: number[]; // detected cut positions, seconds, ascending, within (0, duration)
  shotCount: number; // cutTimes.length + 1
  averageShotLength: number; // durationSec / shotCount
  threshold: number; // scene-detection threshold used
};

// Pulls the pts_time of each detected scene change out of ffmpeg's showinfo
// stderr. Dedupes (a frame can log twice) and sorts.
export function parseShowinfoCutTimes(stderr: string): number[] {
  const times: number[] = [];
  for (const m of stderr.matchAll(/pts_time:([0-9]+(?:\.[0-9]+)?)/g)) times.push(Number(m[1]));
  return [...new Set(times)].sort((a, b) => a - b);
}

// Pure math, separated for testing: cuts outside (0, duration) are dropped.
export function computeShotLength(durationSec: number, cutTimes: number[], threshold = 0.3): ShotLengthResult {
  const cuts = cutTimes.filter((t) => t > 0 && t < durationSec);
  const shotCount = cuts.length + 1;
  return {
    durationSec,
    cutTimes: cuts,
    shotCount,
    averageShotLength: durationSec / shotCount,
    threshold,
  };
}

// Measures a video file. Requires ffmpeg + ffprobe on PATH.
export async function measureShotLength(videoPath: string, threshold = 0.3): Promise<ShotLengthResult> {
  const probe = await run(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath],
    { maxBuffer: 4 * 1024 * 1024 }
  );
  const durationSec = Number(probe.stdout.trim());
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error(`ffprobe returned no usable duration for ${videoPath}: ${probe.stdout.trim()}`);
  }
  // showinfo logs to stderr; '-f null -' decodes without writing output.
  const det = await run(
    'ffmpeg',
    ['-i', videoPath, '-vf', `select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  return computeShotLength(durationSec, parseShowinfoCutTimes(det.stderr), threshold);
}
