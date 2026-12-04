// Moment scouting (idea from the peakcut review, RESEARCH.md section C;
// original code): find where the audio jumps - shouting, laughing, sudden
// emphasis - so a scout (human or, later, an AI outside the engine) reads an
// annotated timeline instead of the raw one. Analysis only: never cuts.
//
// Loudness comes from ffmpeg's ebur128 filter in metadata mode (momentary
// loudness, one line per ~100ms). A marker is a point louder than the rolling
// median by at least `jumpDb`, after a quiet-enough gap so one shout does not
// mark twenty times.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const run = promisify(execFile);

export type LoudnessPoint = { t: number; loudnessDb: number }; // momentary, LUFS
export type LoudMarker = { t: number; loudnessDb: number; jumpDb: number };

// Pulls momentary loudness (lavfi.r128.M) out of ametadata=print output.
// The graph is ebur128=metadata=1,ametadata=print: ebur128 attaches M to each
// frame, ametadata prints "frame:N ... pts_time:T" + "lavfi.r128.M=value".
export function parseEbur128(stdout: string): LoudnessPoint[] {
  const points: LoudnessPoint[] = [];
  let pts: number | null = null;
  for (const line of stdout.split('\n')) {
    const fm = line.match(/frame:\d+\s+pts:\d+\s+pts_time:([0-9.]+)/);
    if (fm) {
      pts = Number(fm[1]);
      continue;
    }
    const mm = line.match(/lavfi\.r128\.M=(-?[0-9.]+)/);
    if (mm && pts !== null) {
      points.push({ t: pts, loudnessDb: Number(mm[1]) });
      pts = null;
    }
  }
  return points;
}

// Rolling median over a centred window; -inf/-120 silence points are ignored.
export function rollingMedian(points: LoudnessPoint[], windowPts: number): (number | null)[] {
  const clean = points.map((p) => (p.loudnessDb <= -100 ? null : p.loudnessDb));
  return clean.map((_, i) => {
    const lo = Math.max(0, i - windowPts);
    const hi = Math.min(clean.length - 1, i + windowPts);
    const w = clean.slice(lo, hi + 1).filter((v): v is number => v !== null).sort((a, b) => a - b);
    if (!w.length) return null;
    return w.length % 2 ? w[(w.length - 1) / 2] : (w[w.length / 2 - 1] + w[w.length / 2]) / 2;
  });
}

// Markers: jump >= jumpDb over the local median, at least minGapSec apart.
export function findLoudMarkers(
  points: LoudnessPoint[],
  opts: { jumpDb?: number; minGapSec?: number; windowPts?: number } = {}
): LoudMarker[] {
  const { jumpDb = 6, minGapSec = 2, windowPts = 50 } = opts;
  const medians = rollingMedian(points, windowPts);
  const out: LoudMarker[] = [];
  let last = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const med = medians[i];
    if (med === null) continue;
    const jump = points[i].loudnessDb - med;
    if (jump >= jumpDb && points[i].t - last >= minGapSec) {
      out.push({ t: points[i].t, loudnessDb: points[i].loudnessDb, jumpDb: Math.round(jump * 10) / 10 });
      last = points[i].t;
    }
  }
  return out;
}

export async function measureLoudness(audioPath: string): Promise<LoudnessPoint[]> {
  // ametadata=print writes to a file (file=- / pipe: are not accepted for
  // audio filtergraphs by the vendored ffmpeg), so use a temp file.
  const out = join(mkdtempSync(join(tmpdir(), 'loud-')), 'meta.txt');
  await run('ffmpeg', [
    '-hide_banner', '-nostats', '-i', audioPath,
    '-af', `ebur128=metadata=1,ametadata=print:file=${out}`, '-f', 'null', '-',
  ]);
  const text = readFileSync(out, 'utf8');
  rmSync(dirname(out), { recursive: true, force: true });
  return parseEbur128(text);
}

export async function scoutMoments(
  audioPath: string,
  opts: { jumpDb?: number; minGapSec?: number } = {}
): Promise<{ points: number; markers: LoudMarker[] }> {
  const points = await measureLoudness(audioPath);
  return { points: points.length, markers: findLoudMarkers(points, opts) };
}
