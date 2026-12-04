import { describe, expect, it } from 'vitest';
import { cropFilters, faceAnchor, planCrops, targetCrop } from '../src/tools/reframe.js';

describe('reframe.targetCrop', () => {
  it('computes the widest 9:16 window that fits', () => {
    expect(targetCrop(1920, 1080)).toEqual({ x: 656, y: 0, w: 608, h: 1080 });
  });
  it('keeps the full frame when the source is already narrower', () => {
    const c = targetCrop(360, 640);
    expect(c.w).toBe(360);
    expect(c.h).toBe(640);
  });
});

describe('reframe.faceAnchor', () => {
  it('score-weights face centres and ignores weak faces', () => {
    const a = faceAnchor([
      { x: 100, y: 100, w: 50, h: 50, score: 0.9 },
      { x: 900, y: 100, w: 50, h: 50, score: 0.3 }, // below threshold
    ]);
    expect(a).not.toBeNull();
    expect(a!.cx).toBeCloseTo(125, 5);
  });
  it('returns null with no faces', () => {
    expect(faceAnchor([])).toBeNull();
  });
});

describe('reframe.planCrops', () => {
  const src = { width: 1920, height: 1080 };
  const face = (x: number, score = 0.9) => [{ x, y: 200, w: 100, h: 100, score }];
  const sample = (t: number, faces: ReturnType<typeof face>) => ({ frame: Math.round(t * 30), t, faces });

  it('follows the face, clamps inside the frame, and holds through no-face samples', () => {
    const samples = [
      sample(0, face(300)), // anchor cx=350 -> box x=47
      sample(1, []), // no face: keep
      sample(2, face(1500)), // anchor cx=1550 -> x would be 1247, clamps to 1920-606=1314
      sample(3, face(1500)),
    ];
    const segs = planCrops(src, samples, { deadbandPx: 40 });
    expect(segs.length).toBe(2);
    expect(segs[0].fromSec).toBe(0);
    expect(segs[0].toSec).toBe(2);
    expect(segs[1].box.x).toBe(1246); // follows the face, no clamp needed
    expect(segs[1].toSec).toBe(3);
  });

  it('does not move the box for sub-deadband shifts', () => {
    const samples = [sample(0, face(300)), sample(1, face(310))]; // 10px shift
    const segs = planCrops(src, samples, { deadbandPx: 40 });
    expect(segs.length).toBe(1);
  });
});

describe('reframe.cropFilters', () => {
  it('emits ffmpeg crop strings', () => {
    expect(cropFilters([{ fromSec: 0, toSec: 1, box: { x: 10, y: 20, w: 606, h: 1080 } }])).toEqual([
      'crop=606:1080:10:20',
    ]);
  });
});
