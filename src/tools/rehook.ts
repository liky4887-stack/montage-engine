// E4 (RESEARCH-DEEP.md, from S1/S2/S3): rehook markers for long videos.
// MrBeast doctrine: a re-engagement beat every 2-4 minutes (S1: planned at
// ~3:00 and ~6:00; S3: median 2 rehooks per video, landing in the tension
// trough after a payoff, never in the first 10s).
//
// Analysis/annotation only: given the video's beats (payoffs / segment ends,
// supplied by the caller from pause analysis, scene cuts or review), report
// the windows where a rehook must exist and which are uncovered. It never
// edits.

export type RehookOptions = {
  minIntervalSec?: number; // earliest a rehook is due after the last beat, default 120
  maxIntervalSec?: number; // latest a rehook may land, default 240
  openingSec?: number; // the opening covers itself, default 10 (S3: never in the first 10s)
};

export type RehookWindow = { dueAfterSec: number; dueBySec: number; coveredBySec?: number };

export type RehookReport = {
  windows: RehookWindow[];
  uncovered: RehookWindow[];
  ok: boolean;
};

// beatsSec: times of attention beats (hook at 0 implied). For each beat, the
// next rehook is due in (beat+min, beat+max]; a beat counts as covering the
// window it falls in. Windows past the video's end are dropped.
export function rehookReport(durationSec: number, beatsSec: number[], opts: RehookOptions = {}): RehookReport {
  const minI = opts.minIntervalSec ?? 120;
  const maxI = opts.maxIntervalSec ?? 240;
  const opening = opts.openingSec ?? 10;
  const beats = [0, ...[...beatsSec].sort((a, b) => a - b)];
  const windows: RehookWindow[] = [];
  for (const beat of beats) {
    const dueAfter = Math.max(beat + minI, opening);
    const dueBy = beat + maxI;
    if (dueAfter >= durationSec) break; // video ends before another rehook is due
    const coveredBy = beats.find((b) => b >= dueAfter && b <= Math.min(dueBy, durationSec));
    windows.push({ dueAfterSec: dueAfter, dueBySec: Math.min(dueBy, durationSec), coveredBySec: coveredBy });
  }
  const uncovered = windows.filter((w) => w.coveredBySec === undefined);
  return { windows, uncovered, ok: uncovered.length === 0 };
}
