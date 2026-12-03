// Zoom keyframes -> animated ffmpeg crop expression. crop evaluates 't' per
// frame, so a piecewise zoom factor z(t) gives smooth punch-ins/outs with no
// extra tools. MrBeast rhythm = alternating in/out zooms on a beat.

import type { EditPlan } from '../schemas.js';

type Zoom = EditPlan['zooms'][number];

function num(n: number): string {
  return n.toFixed(4).replace(/\.?0+$/, '') || '0';
}

// Progress 0..1 of t through [start,end], with easing applied.
function progressExpr(z: Zoom): string {
  const p = `clip((t-${num(z.start)})/${num(z.end - z.start)},0,1)`;
  switch (z.easing) {
    case 'easeIn':
      return `pow(${p},2)`;
    case 'easeOut':
      return `(1-pow(1-${p},2))`;
    case 'snap':
      return `gte(t,${num(z.start)})`;
    default:
      return p;
  }
}

function zoomSegment(z: Zoom): string {
  // from + (to-from)*progress
  return `(${num(z.from)}+${num(z.to - z.from)}*${progressExpr(z)})`;
}

// Piecewise z(t): nested if() over sorted zooms, 1 outside any zoom.
export function zoomExpression(zooms: Zoom[]): string {
  if (zooms.length === 0) return '1';
  const zs = [...zooms].sort((a, b) => a.start - b.start);
  let expr = num(zs[zs.length - 1].to); // after the last zoom, hold its final scale
  for (let i = zs.length - 1; i >= 0; i--) {
    const z = zs[i];
    const rest = i === 0 ? '1' : num(zs[i - 1].to); // between zooms, hold previous final scale
    expr = `if(lt(t,${num(z.start)}),${rest},if(lt(t,${num(z.end)}),${zoomSegment(z)},${expr}))`;
  }
  return expr;
}

// Full crop filter: zoom around the frame centre, or the focus point if given.
export function buildZoomFilter(zooms: Zoom[], focus?: { x: number; y: number }): string {
  const z = zoomExpression(zooms);
  const cx = focus ? num(focus.x) : '0.5';
  const cy = focus ? num(focus.y) : '0.5';
  return (
    `crop=w='iw/(${z})':h='ih/(${z})':` +
    `x='clip(${cx}*iw-iw/(${z})/2,0,iw-iw/(${z}))':` +
    `y='clip(${cy}*ih-ih/(${z})/2,0,ih-ih/(${z}))'`
  );
}

// Auto rhythm: alternating punch-in / punch-out around a beat, like the
// attention-holding zoom pattern in fast-cut creator videos.
export function mrbeastRhythm(
  durationSec: number,
  opts: { beatSec?: number; depth?: number } = {}
): Zoom[] {
  const beat = opts.beatSec ?? 1.4;
  const depth = opts.depth ?? 0.18; // 1.0 -> 1.18 and back
  const zooms: Zoom[] = [];
  let t = 0;
  let dir: 'in' | 'out' = 'in';
  while (t + beat <= durationSec) {
    zooms.push(
      dir === 'in'
        ? { start: t, end: t + beat, from: 1, to: 1 + depth, easing: 'easeOut' }
        : { start: t, end: t + beat, from: 1 + depth, to: 1, easing: 'easeIn' }
    );
    t += beat;
    dir = dir === 'in' ? 'out' : 'in';
  }
  return zooms;
}
