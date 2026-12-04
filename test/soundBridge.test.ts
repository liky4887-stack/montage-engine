import { describe, expect, it } from 'vitest';
import { buildSoundBridgeCutFilter } from '../src/pipeline/soundBridge.js';

describe('buildSoundBridgeCutFilter (E3/#6 J- and L-cuts)', () => {
  it('widens only the audio trims and delays each to its picture position', () => {
    const { filterComplex, videoDurationSec } = buildSoundBridgeCutFilter([
      { in: 0, out: 5, audioLeadMs: 0, audioTrailMs: 250 }, // L-cut: audio runs 250ms under the next picture
      { in: 10, out: 14, audioLeadMs: 150, audioTrailMs: 0 }, // J-cut: audio starts 150ms early
    ]);
    expect(videoDurationSec).toBe(9);
    // video trims at the cut points
    expect(filterComplex).toContain('[0:v]trim=start=0.000:end=5.000');
    expect(filterComplex).toContain('[0:v]trim=start=10.000:end=14.000');
    // audio trims widened by the offsets
    expect(filterComplex).toContain('[0:a]atrim=start=0.000:end=5.250');
    expect(filterComplex).toContain('[0:a]atrim=start=9.850:end=14.000');
    // clip 2 audio placed 150ms before its picture at 5s -> 4850ms
    expect(filterComplex).toContain('adelay=4850:all=1');
    // mixed without volume normalization, cropped to the video length
    expect(filterComplex).toContain('amix=inputs=2:duration=longest:normalize=0,atrim=0:9.000');
  });

  it('produces a single stream pair for one clip', () => {
    const { filterComplex } = buildSoundBridgeCutFilter([{ in: 2, out: 6, audioLeadMs: 0, audioTrailMs: 0 }]);
    expect(filterComplex).toContain('concat=n=1:v=1:a=0');
    expect(filterComplex).toContain('amix=inputs=1');
  });
});
