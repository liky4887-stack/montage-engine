import { describe, expect, it } from 'vitest';
import { computeShotLength, parseShowinfoCutTimes } from '../src/tools/shotLength.js';

describe('parseShowinfoCutTimes', () => {
  it('extracts pts_time values, dedupes and sorts', () => {
    const stderr = [
      '[Parsed_showinfo_1 @ 0x55] n:   3 pts:  18432 pts_time:3.52  pos:  90000 fmt:yuv420p',
      '[Parsed_showinfo_1 @ 0x55] n:   1 pts:  10240 pts_time:2     pos:  30000 fmt:yuv420p',
      '[Parsed_showinfo_1 @ 0x55] n:   5 pts:  34000 pts_time:6.52  pos: 150000 fmt:yuv420p',
      '[Parsed_showinfo_1 @ 0x55] n:   5 pts:  34000 pts_time:6.52  pos: 150000 fmt:yuv420p',
      'frame=  250 fps=0.0 q=-0.0 Lsize=N/A time=00:00:08.32 bitrate=N/A speed=16.6x',
    ].join('\n');
    expect(parseShowinfoCutTimes(stderr)).toEqual([2, 3.52, 6.52]);
  });

  it('returns [] when no scene changes were logged', () => {
    expect(parseShowinfoCutTimes('frame=   10 fps=10 q=-0.0 Lsize=N/A\n')).toEqual([]);
  });
});

describe('computeShotLength', () => {
  it('computes shot count and ASL from cuts (S4 fixture: 2, 1.5, 3, 2.5s shots in 9s)', () => {
    const r = computeShotLength(9, [2, 3.52, 6.52]);
    expect(r.shotCount).toBe(4);
    expect(r.averageShotLength).toBeCloseTo(2.25, 5);
    expect(r.cutTimes).toEqual([2, 3.52, 6.52]);
    expect(r.threshold).toBe(0.3);
  });

  it('treats a cut-free video as one shot', () => {
    const r = computeShotLength(8.54, []);
    expect(r.shotCount).toBe(1);
    expect(r.averageShotLength).toBeCloseTo(8.54, 5);
  });

  it('drops cuts at or outside the duration bounds', () => {
    const r = computeShotLength(10, [0, 5, 10, 12]);
    expect(r.cutTimes).toEqual([5]);
    expect(r.shotCount).toBe(2);
    expect(r.averageShotLength).toBeCloseTo(5, 5);
  });

  it('records the threshold used', () => {
    expect(computeShotLength(10, [5], 0.45).threshold).toBe(0.45);
  });
});
