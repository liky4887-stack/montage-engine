// Tick/accent SFX: short synthesized descending whoosh on selected word starts.
// Design from the reference video's measured SFX (see analysis 2026-12-04):
// descending chirp ~4kHz -> ~1.5kHz over 0.12s, fast decay, varied placement,
// strongest early, never on every word. Synthesized via ffmpeg lavfi: no assets.

import type { EditPlan } from '../schemas.js';
import { groupWordsIntoCues } from '../tools/srt.js';

type Word = EditPlan['captions']['words'][number];

export type Tick = { time: number; gain: number; f0: number; f1: number; dur: number };

// Deterministic PRNG (mulberry32): same seed = same tick list, so renders repeat.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function selectTicks(
  words: Word[],
  cfg: { density: number; seed: number }
): Tick[] {
  if (words.length === 0 || cfg.density <= 0) return [];
  const rnd = mulberry32(cfg.seed);
  const cueStarts = new Set<number>();
  for (const cue of groupWordsIntoCues(words)) cueStarts.add(cue[0].start);

  const ticks: Tick[] = [];
  const sentenceBoostUntil = words[0].start + 3; // strongest at the start
  for (const w of words) {
    const isCueStart = cueStarts.has(w.start);
    const early = w.start <= sentenceBoostUntil;
    // Cue starts almost always tick; other words sampled at density. Early
    // words get a boost so the opening hits hardest.
    const p = isCueStart ? 0.9 : early ? Math.min(1, cfg.density * 1.6) : cfg.density;
    if (rnd() > p) continue;
    const f0 = 3800 + rnd() * 700; // 3.8-4.5 kHz start
    const f1 = 1300 + rnd() * 500; // 1.3-1.8 kHz end
    ticks.push({
      time: w.start,
      gain: early ? 1 : 0.55 + rnd() * 0.35,
      f0,
      f1,
      dur: 0.1 + rnd() * 0.06, // 0.10-0.16s
    });
  }
  return ticks;
}

function num(n: number): string {
  return n.toFixed(4).replace(/\.?0+$/, '') || '0';
}

// One aevalsrc term per tick: chirp with quadratic phase (falling pitch),
// exponential decay, gated to its own window. Volume in dB applied to gain.
// The decay uses abs(t-t0): ffmpeg evaluates every term at every t, and a bare
// exp(-k*(t-t0)) overflows to Inf for t<t0, turning 0*Inf into NaN downstream.
export function tickExpression(ticks: Tick[], volumeDb: number): string {
  const scale = Math.pow(10, volumeDb / 20);
  const terms = ticks.map((tk) => {
    const t0 = num(tk.time);
    const t1 = num(tk.time + tk.dur);
    const d = num(tk.dur);
    const g = num(tk.gain * scale);
    const sweep = num((tk.f1 - tk.f0) / (2 * tk.dur));
    // phase = 2*PI*(f0*u + ((f1-f0)/(2*dur))*u^2), u = t - t0
    return `between(t,${t0},${t1})*${g}*sin(6.2831853*(${num(tk.f0)}*(t-${t0})+${sweep}*pow(t-${t0},2)))*exp(-${num(3.5 / tk.dur)}*abs(t-${t0}))`;
  });
  return terms.join('+') || '0';
}

// Full filter_complex: synthesize ticks, mix under the voice untouched.
export function buildTickMixFilter(ticks: Tick[], volumeDb: number, durationSec: number): string {
  const expr = tickExpression(ticks, volumeDb);
  return (
    `aevalsrc='${expr}':s=44100:d=${num(durationSec)}[tick];` +
    `[0:a][tick]amix=inputs=2:duration=first:normalize=0[aout]`
  );
}
