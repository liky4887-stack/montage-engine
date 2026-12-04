import { describe, expect, it } from 'vitest';
import {
  buildHeat,
  parseCommentsFile,
  parseTimestampToken,
  pickSegments,
  snapToGap,
  type Word,
} from '../src/tools/viralScout.js';

describe('viralScout.parseTimestampToken', () => {
  it('parses mm:ss and h:mm:ss', () => {
    expect(parseTimestampToken('1:23')).toBe(83);
    expect(parseTimestampToken('12:34')).toBe(754);
    expect(parseTimestampToken('1:02:34')).toBe(3754);
  });
  it('rejects non-timestamps and bad ranges', () => {
    expect(parseTimestampToken('hello')).toBeNull();
    expect(parseTimestampToken('1:75')).toBeNull();
    expect(parseTimestampToken('123')).toBeNull();
  });
});

describe('viralScout.parseCommentsFile', () => {
  it('parses a JSON array with t or timestamp fields', () => {
    const json = JSON.stringify([
      { t: 83, likes: 12, text: 'this part' },
      { timestamp: '3:21', likes: 2 },
      { noTime: true },
    ]);
    const refs = parseCommentsFile(json);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toEqual({ t: 83, likes: 12, text: 'this part' });
    expect(refs[1].t).toBe(201);
  });
  it('parses plain-text lines: first timestamp token, trailing likes', () => {
    const text = ['the part at 1:23 is gold 45 likes', '3:21 made me cry', 'no timestamp here'].join('\n');
    const refs = parseCommentsFile(text);
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({ t: 83, likes: 45 });
    expect(refs[1]).toMatchObject({ t: 201, likes: 0 });
  });
  it('returns [] for empty input', () => {
    expect(parseCommentsFile('')).toEqual([]);
    expect(parseCommentsFile('   \n  ')).toEqual([]);
  });
});

describe('viralScout.buildHeat', () => {
  it('normalises each signal independently to 0..1', () => {
    const heat = buildHeat(60, {
      bucketSec: 10,
      comments: [{ t: 5, likes: 9, text: '' }],
      loudMarkers: [{ t: 25, jumpDb: 8 }],
      words: [
        { t0: 45, t1: 45.4, word: 'why?' },
        { t0: 45.5, t1: 45.9, word: 'because' },
      ],
    });
    expect(heat[0].comments).toBe(1);
    expect(heat[2].loudness).toBe(1);
    expect(heat[4].pacing).toBe(1); // 3 units (2 words + 2 for '?') normalised to itself
    expect(heat[0].loudness).toBe(0);
  });
  it('ranks by analysis alone when there are no comments', () => {
    const heat = buildHeat(30, { bucketSec: 5, loudMarkers: [{ t: 10, jumpDb: 7 }] });
    expect(heat.every((b) => b.comments === 0)).toBe(true);
    expect(Math.max(...heat.map((b) => b.loudness))).toBe(1);
  });
});

describe('viralScout.snapToGap', () => {
  const words: Word[] = [
    { t0: 0, t1: 1, word: 'a' },
    { t0: 1.5, t1: 2.5, word: 'b' }, // gap 1.0..1.5
    { t0: 2.6, t1: 3.6, word: 'c' }, // tiny gap
    { t0: 4.2, t1: 5, word: 'd' }, // gap 3.6..4.2
  ];
  it('snaps backwards to the nearest wide-enough gap', () => {
    expect(snapToGap(words, 1.2, -1, 3, 0.25)).toBe(1.0);
  });
  it('snaps forwards to the nearest wide-enough gap', () => {
    expect(snapToGap(words, 3.0, 1, 3, 0.25)).toBe(3.6);
  });
  it('falls back to t when no gap qualifies in range', () => {
    expect(snapToGap(words, 0.2, -1, 0.1, 0.25)).toBe(0.2);
  });
});

describe('viralScout.pickSegments', () => {
  const words: Word[] = [];
  // speech from 70..100 with a pause at 84..85, and from 200..230
  for (let t = 70; t < 84; t += 0.5) words.push({ t0: t, t1: t + 0.4, word: 'word' });
  for (let t = 85; t < 100; t += 0.5) words.push({ t0: t, t1: t + 0.4, word: 'why?' });
  for (let t = 200; t < 230; t += 0.8) words.push({ t0: t, t1: t + 0.5, word: 'slow' });

  it('ranks the comment-backed moment first and gives reasons', () => {
    const segs = pickSegments(300, {
      bucketSec: 5,
      comments: [
        { t: 88, likes: 40, text: 'this part' },
        { t: 90, likes: 12, text: 'yes' },
      ],
      loudMarkers: [{ t: 86, jumpDb: 9 }],
      words,
      targetLenSec: 30,
      maxSegments: 3,
    });
    expect(segs.length).toBeGreaterThanOrEqual(1);
    const top = segs[0];
    expect(top.start).toBeLessThanOrEqual(88);
    expect(top.end).toBeGreaterThanOrEqual(90);
    expect(top.score.comments).toBeGreaterThan(0);
    expect(top.reasons.join(' ')).toMatch(/comments/);
    expect(top.reasons.join(' ')).toMatch(/loudness/);
  });

  it('drops a segment whose middle third is a static span', () => {
    const segs = pickSegments(120, {
      bucketSec: 5,
      comments: [{ t: 30, likes: 50, text: 'wow' }],
      loudMarkers: [{ t: 30, jumpDb: 10 }],
      words: [],
      staticSpans: [{ t0: 18, t1: 42 }], // frozen frame across the whole peak
      targetLenSec: 30,
      maxSegments: 3,
    });
    expect(segs).toEqual([]);
  });

  it('never overlaps picked segments and respects maxSegments', () => {
    const comments = [10, 60, 110, 160, 210, 260].map((t) => ({ t, likes: 5, text: '' }));
    const segs = pickSegments(300, { bucketSec: 5, comments, targetLenSec: 20, maxSegments: 4 });
    expect(segs.length).toBeLessThanOrEqual(4);
    const sorted = [...segs].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].start).toBeGreaterThanOrEqual(sorted[i - 1].end);
    }
  });

  it('returns [] for a signal-free video', () => {
    expect(pickSegments(120, {})).toEqual([]);
  });

  it('is deterministic', () => {
    const input = {
      bucketSec: 5,
      comments: [{ t: 88, likes: 40, text: 'this part' }],
      loudMarkers: [{ t: 86, jumpDb: 9 }],
      words,
      targetLenSec: 30,
    };
    expect(pickSegments(300, input)).toEqual(pickSegments(300, input));
  });
});
