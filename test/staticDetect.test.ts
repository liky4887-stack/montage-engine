import { describe, expect, it } from 'vitest';
import { findStaticSpans, parseSignalstats } from '../src/tools/staticDetect.js';

describe('staticDetect.parseSignalstats', () => {
  it('pairs frames with their YAVG diff', () => {
    const out = [
      'frame:0    pts:0       pts_time:0',
      'lavfi.signalstats.YAVG=1.23',
      'frame:1    pts:2560    pts_time:0.033',
      'lavfi.signalstats.YAVG=0.05',
    ].join('\n');
    expect(parseSignalstats(out)).toEqual([
      { frame: 0, ptsTime: 0, yavg: 1.23 },
      { frame: 1, ptsTime: 0.033, yavg: 0.05 },
    ]);
  });
});

describe('staticDetect.findStaticSpans', () => {
  const diffs = [
    ...Array.from({ length: 30 }, (_, i) => ({ frame: i, ptsTime: i / 30, yavg: 2.0 })), // 0-1s moving
    ...Array.from({ length: 90 }, (_, i) => ({ frame: 30 + i, ptsTime: 1 + i / 30, yavg: 0.1 })), // 1-4s frozen
    ...Array.from({ length: 30 }, (_, i) => ({ frame: 120 + i, ptsTime: 4 + i / 30, yavg: 1.8 })), // moving
    ...Array.from({ length: 9 }, (_, i) => ({ frame: 150 + i, ptsTime: 5 + i / 30, yavg: 0.1 })), // 0.3s frozen: too short
  ];

  it('finds the frozen span and skips short blips', () => {
    const spans = findStaticSpans(diffs, { threshold: 0.5, minSpanSec: 1 });
    expect(spans).toHaveLength(1);
    expect(spans[0].startSec).toBeCloseTo(1, 5);
    expect(spans[0].endSec).toBeCloseTo(4, 5);
    expect(spans[0].meanYavg).toBeLessThan(0.5);
  });

  it('returns nothing when everything moves', () => {
    const moving = diffs.map((d) => ({ ...d, yavg: 2 }));
    expect(findStaticSpans(moving)).toEqual([]);
  });
});
