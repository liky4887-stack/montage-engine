// Static-screen / ad-slate detection (idea from the peakcut review,
// RESEARCH.md section C; original code): a clip cut from a frozen "be right
// back" slate or an ad card is worthless, so those spans are found and
// reported. Analysis only: marks spans, never cuts them.
//
// Metric: mean per-frame luma (YAVG) of the difference between consecutive
// frames (ffmpeg tblend=difference -> signalstats). A flat, near-zero span is
// a frozen frame; real content sits far above the threshold (peakcut measured
// ~0.19 for slates vs ~1.6-2.5 for gameplay; default here is 0.5, tunable).

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export type FrameDiff = { frame: number; ptsTime: number; yavg: number };
export type StaticSpan = { startSec: number; endSec: number; meanYavg: number };

// Parses metadata=print lines: "frame:12 pts_time:0.4 ..." + "lavfi.signalstats.YAVG=0.03".
export function parseSignalstats(stdout: string): FrameDiff[] {
  const out: FrameDiff[] = [];
  let frame: number | null = null;
  let pts = 0;
  for (const line of stdout.split('\n')) {
    const fm = line.match(/frame:(\d+)\s+pts:(\d+)\s+pts_time:([0-9.]+)/);
    if (fm) {
      frame = Number(fm[1]);
      pts = Number(fm[3]);
      continue;
    }
    const ym = line.match(/lavfi\.signalstats\.YAVG=([0-9.]+)/);
    if (ym && frame !== null) {
      out.push({ frame, ptsTime: pts, yavg: Number(ym[1]) });
      frame = null;
    }
  }
  return out;
}

// Spans where every frame's diff stays under threshold for at least minSpanSec.
export function findStaticSpans(
  diffs: FrameDiff[],
  opts: { threshold?: number; minSpanSec?: number } = {}
): StaticSpan[] {
  const { threshold = 0.5, minSpanSec = 1 } = opts;
  const spans: StaticSpan[] = [];
  let start: number | null = null;
  let sum = 0;
  let n = 0;
  const close = (endSec: number) => {
    if (start !== null && endSec - start >= minSpanSec)
      spans.push({ startSec: start, endSec, meanYavg: n ? Math.round((sum / n) * 1000) / 1000 : 0 });
    start = null;
    sum = 0;
    n = 0;
  };
  for (const d of diffs) {
    if (d.yavg < threshold) {
      if (start === null) start = d.ptsTime;
      sum += d.yavg;
      n++;
    } else {
      close(d.ptsTime);
    }
  }
  close(diffs.length ? diffs[diffs.length - 1].ptsTime : 0);
  return spans;
}

export async function detectStaticSpans(
  videoPath: string,
  opts: { threshold?: number; minSpanSec?: number } = {}
): Promise<{ frames: number; spans: StaticSpan[] }> {
  const { stdout } = await run(
    'ffmpeg',
    [
      '-hide_banner', '-nostats', '-i', videoPath,
      '-vf', 'tblend=all_mode=difference,signalstats,metadata=mode=print:file=-',
      '-f', 'null', '-',
    ],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  const diffs = parseSignalstats(stdout);
  return { frames: diffs.length, spans: findStaticSpans(diffs, opts) };
}
