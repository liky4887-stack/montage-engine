import { describe, expect, it } from 'vitest';
import { findLoudMarkers, parseEbur128, rollingMedian } from '../src/tools/momentScout.js';

describe('momentScout.parseEbur128', () => {
  it('pulls momentary loudness points from ebur128 metadata output', () => {
    const stdout = [
      'frame:0    pts:0       pts_time:0.1',
      'lavfi.r128.M=-30.5',
      'lavfi.r128.S=-120.7',
      'frame:1    pts:1600    pts_time:0.2',
      'lavfi.r128.M=-18.2',
      'noise line',
    ].join('\n');
    expect(parseEbur128(stdout)).toEqual([
      { t: 0.1, loudnessDb: -30.5 },
      { t: 0.2, loudnessDb: -18.2 },
    ]);
  });
});

describe('momentScout.rollingMedian', () => {
  it('computes a centred rolling median and skips silence', () => {
    const pts = [0, 1, 2, 3, 4].map((t) => ({ t, loudnessDb: t === 2 ? -120 : -20 }));
    const med = rollingMedian(pts, 1);
    expect(med[2]).toBe(-20); // window -20,-20 (silence dropped)
  });
});

describe('momentScout.findLoudMarkers', () => {
  it('marks jumps over the local median, respecting the gap', () => {
    const pts = [];
    for (let i = 0; i < 100; i++) pts.push({ t: i * 0.1, loudnessDb: -30 });
    for (let i = 100; i < 110; i++) pts.push({ t: i * 0.1, loudnessDb: -18 }); // shout
    for (let i = 110; i < 220; i++) pts.push({ t: i * 0.1, loudnessDb: -30 });
    for (let i = 220; i < 230; i++) pts.push({ t: i * 0.1, loudnessDb: -16 }); // second shout
    const markers = findLoudMarkers(pts, { jumpDb: 6, minGapSec: 2, windowPts: 50 });
    expect(markers.length).toBe(2);
    expect(markers[0].t).toBeCloseTo(10.0, 1);
    expect(markers[1].t).toBeCloseTo(22.0, 1);
    expect(markers[0].jumpDb).toBeGreaterThanOrEqual(6);
  });

  it('does not mark a steady loud bed (no jump)', () => {
    const pts = [];
    for (let i = 0; i < 200; i++) pts.push({ t: i * 0.1, loudnessDb: -18 });
    expect(findLoudMarkers(pts)).toEqual([]);
  });
});
