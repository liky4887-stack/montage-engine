// #7 (RESEARCH.md A6): music sits under the voice. When a plan carries a
// music bed, the bed drops to the floor level while anyone speaks and comes
// back up in the gaps. This module computes the duck segments from word
// timings and renders the ffmpeg volume automation. Off by default:
// plan.audio.duck defaults to false and nothing calls this without it.
//
// Segmented gain, not sidechain: the speech timings are already known from
// the alignment, so measured ducking is exact and testable where a
// sidechain compressor would need tuning per track.

export type DuckOptions = {
  floorDb?: number; // music level under speech, default -18 (study range -15..-20)
  preRollMs?: number; // start ducking this early before a word, default 80
  releaseMs?: number; // hold this long after a word ends, default 250
  mergeGapMs?: number; // gaps shorter than this stay ducked, default 350
};

export type DuckSegment = { start: number; end: number }; // seconds, ducked region

// Merges word intervals into ducked regions with padding. Words closer than
// mergeGapMs share one region so the music does not pump between words.
export function duckSegments(words: Array<{ start: number; end: number }>, opts: DuckOptions = {}): DuckSegment[] {
  const pre = (opts.preRollMs ?? 80) / 1000;
  const rel = (opts.releaseMs ?? 250) / 1000;
  const mergeGap = (opts.mergeGapMs ?? 350) / 1000;
  const sorted = [...words].sort((a, b) => a.start - b.start);
  const segments: DuckSegment[] = [];
  for (const w of sorted) {
    const start = Math.max(0, w.start - pre);
    const end = w.end + rel;
    const last = segments[segments.length - 1];
    if (last && start - last.end <= mergeGap) {
      last.end = Math.max(last.end, end);
    } else {
      segments.push({ start, end });
    }
  }
  return segments;
}

// Renders the segments as an ffmpeg volume expression: music plays at 1.0
// outside segments, at 10^(floorDb/20) inside them. One expression, no keyframe
// clicks: the volume filter interpolates instantly, which at <=0.35s gaps
// reads as a fast dip, not a pump.
export function buildDuckVolumeExpression(segments: DuckSegment[], floorDb = -18): string {
  if (segments.length === 0) return '1';
  const gain = Math.pow(10, floorDb / 20);
  const g = gain.toFixed(4);
  // Nested if(): inside any segment -> g, else 1.
  let expr = '1';
  for (const s of [...segments].reverse()) {
    expr = `if(between(t\\,${s.start.toFixed(3)}\\,${s.end.toFixed(3)})\\,${g}\\,${expr})`;
  }
  return expr;
}

// Full filter snippet for a music input already labelled [music].
export function buildDuckFilter(segments: DuckSegment[], floorDb = -18): string {
  return `[music]volume='${buildDuckVolumeExpression(segments, floorDb)}':eval=frame[musicduck]`;
}
