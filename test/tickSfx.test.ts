import { describe, expect, it } from 'vitest';
import { selectTicks, tickExpression, buildTickMixFilter, mulberry32 } from '../src/pipeline/tickSfx.js';

const words = Array.from({ length: 40 }, (_, i) => ({
  word: 'w' + i,
  start: i * 0.4,
  end: i * 0.4 + 0.3,
}));

describe('tick SFX selection', () => {
  it('is deterministic for the same seed', () => {
    const a = selectTicks(words, { density: 0.5, seed: 7 });
    const b = selectTicks(words, { density: 0.5, seed: 7 });
    expect(a).toEqual(b);
    const c = selectTicks(words, { density: 0.5, seed: 8 });
    expect(c).not.toEqual(a);
  });

  it('ticks land exactly on word starts', () => {
    const starts = new Set(words.map((w) => w.start));
    for (const t of selectTicks(words, { density: 0.8, seed: 1 })) {
      expect(starts.has(t.time)).toBe(true);
    }
  });

  it('density 0 selects nothing, density 1 ticks nearly everything', () => {
    expect(selectTicks(words, { density: 0, seed: 1 })).toHaveLength(0);
    const all = selectTicks(words, { density: 1, seed: 1 });
    expect(all.length).toBeGreaterThan(words.length * 0.8);
  });

  it('hits hardest in the opening seconds', () => {
    const ticks = selectTicks(words, { density: 0.5, seed: 3 });
    const early = ticks.filter((t) => t.time <= words[0].start + 3);
    expect(early.length).toBeGreaterThan(0);
    expect(early.every((t) => t.gain === 1)).toBe(true);
  });

  it('synthesizes descending chirps like the reference (4k -> 1.5k, ~0.1-0.16s)', () => {
    for (const t of selectTicks(words, { density: 1, seed: 5 })) {
      expect(t.f0).toBeGreaterThanOrEqual(3800);
      expect(t.f0).toBeLessThanOrEqual(4500);
      expect(t.f1).toBeGreaterThanOrEqual(1300);
      expect(t.f1).toBeLessThanOrEqual(1800);
      expect(t.dur).toBeGreaterThanOrEqual(0.1);
      expect(t.dur).toBeLessThanOrEqual(0.16);
    }
  });

  it('builds a valid aevalsrc expression and mix filter', () => {
    const ticks = selectTicks(words.slice(0, 5), { density: 1, seed: 1 });
    const expr = tickExpression(ticks, -18);
    expect(expr.split('between(t,').length - 1).toBe(ticks.length);
    expect(expr).toContain('exp(-');
    // decay must be bounded for all t (abs), or ffmpeg turns 0*Inf into NaN
    expect(expr).toMatch(/exp\(-[0-9.]+\*abs\(t-/);
    const fc = buildTickMixFilter(ticks, -18, 20);
    expect(fc).toContain('aevalsrc');
    expect(fc).toContain('amix=inputs=2:duration=first:normalize=0');
    expect(fc).toContain('[aout]');
  });

  it('mulberry32 is stable', () => {
    const a = mulberry32(42); const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
