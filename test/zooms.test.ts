import { describe, expect, it } from 'vitest';
import { zoomExpression, buildZoomFilter, mrbeastRhythm } from '../src/pipeline/zooms.js';
import { validateEditPlan } from '../src/schemas.js';

const ctx = { knownFileIds: ['f1'], durations: { f1: 60 }, maxDuration: 600 };

describe('zooms', () => {
  it('is 1 with no zooms', () => {
    expect(zoomExpression([])).toBe('1');
  });

  it('builds a piecewise expression that ramps and holds', () => {
    const expr = zoomExpression([{ start: 1, end: 2, from: 1, to: 1.2, easing: 'linear' }]);
    expect(expr).toContain('if(lt(t,1),1,');
    expect(expr).toContain('clip((t-1)/1,0,1)');
    expect(expr).toContain('1.2');
  });

  it('easing variants produce distinct curves', () => {
    const z = { start: 0, end: 1, from: 1, to: 1.3 };
    expect(zoomExpression([{ ...z, easing: 'easeIn' }])).toContain('pow(');
    expect(zoomExpression([{ ...z, easing: 'easeOut' }])).toContain('1-pow(1-');
    expect(zoomExpression([{ ...z, easing: 'snap' }])).toContain('gte(t,0)');
  });

  it('builds a crop filter centred on the focus point', () => {
    const f = buildZoomFilter([{ start: 0, end: 1, from: 1, to: 1.2, easing: 'linear' }], { x: 0.5, y: 0.4 });
    expect(f.startsWith("crop=w='iw/(")).toBe(true);
    expect(f).toContain('0.4*ih');
  });

  it('mrbeastRhythm alternates punch-in and punch-out within duration', () => {
    const zs = mrbeastRhythm(6, { beatSec: 1.5, depth: 0.2 });
    expect(zs.length).toBe(4);
    expect(zs[0].to).toBeCloseTo(1.2);
    expect(zs[1].to).toBe(1);
    expect(zs[2].to).toBeCloseTo(1.2);
    expect(zs.every((z) => z.end <= 6)).toBe(true);
  });

  it('schema validates zoom bounds and rejects overlaps', () => {
    const base = { version: 1 as const, sourceFiles: ['f1'] };
    const ok = validateEditPlan({ ...base, zooms: [{ start: 0, end: 1, to: 1.2 }] }, ctx);
    expect(ok.ok).toBe(true);
    const bad = validateEditPlan(
      { ...base, zooms: [{ start: 0, end: 2, to: 1.2 }, { start: 1, end: 3, to: 1.5 }] },
      ctx
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.join()).toContain('overlap');
  });
});
