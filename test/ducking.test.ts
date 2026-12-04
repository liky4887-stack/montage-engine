import { describe, expect, it } from 'vitest';
import { duckSegments, buildDuckVolumeExpression, buildDuckFilter } from '../src/tools/ducking.js';

describe('duckSegments (#7 music ducking)', () => {
  it('pads word intervals with pre-roll and release', () => {
    const s = duckSegments([{ start: 1, end: 2 }], { preRollMs: 100, releaseMs: 200 });
    expect(s).toEqual([{ start: 0.9, end: 2.2 }]);
  });

  it('merges words closer than the merge gap so the music does not pump', () => {
    const s = duckSegments([
      { start: 1, end: 1.2 },
      { start: 1.4, end: 1.6 },
    ]);
    expect(s).toHaveLength(1);
    expect(s[0].start).toBeCloseTo(0.92, 5);
  });

  it('keeps separate regions for real pauses', () => {
    const s = duckSegments([
      { start: 1, end: 1.2 },
      { start: 3, end: 3.2 },
    ]);
    expect(s).toHaveLength(2);
  });
});

describe('buildDuckVolumeExpression', () => {
  it('renders a between() expression at the floor gain', () => {
    const expr = buildDuckVolumeExpression([{ start: 1, end: 2 }], -18);
    expect(expr).toContain('between(t\\,1.000\\,2.000)');
    expect(expr).toContain('0.1259'); // 10^(-18/20)
  });

  it('is unity gain with no segments', () => {
    expect(buildDuckVolumeExpression([], -18)).toBe('1');
  });

  it('buildDuckFilter targets the [music] input at frame resolution', () => {
    expect(buildDuckFilter([{ start: 0, end: 1 }])).toMatch(/^\[music\]volume='.*':eval=frame\[musicduck\]$/);
  });
});
