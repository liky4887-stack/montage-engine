import { describe, expect, it } from 'vitest';
import { checkCaptionPlacement, SAFE_AREAS } from '../src/tools/safeArea.js';

describe('checkCaptionPlacement (#5 safe areas)', () => {
  it('accepts the owner default marginV 320/1280 (480px on 1080x1920)', () => {
    const r = checkCaptionPlacement(720, 1280, 320);
    expect(r.marginVPx).toBe(480);
    expect(r.ok).toBe(true);
    expect(r.problems).toEqual([]);
  });

  it('flags captions inside the bottom UI zone', () => {
    const r = checkCaptionPlacement(720, 1280, 250); // 375px < 484-8
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toContain('bottom UI zone');
  });

  it('ships the 1080x1920 preset with the measured zones', () => {
    expect(SAFE_AREAS['1080x1920']).toMatchObject({ top: 250, bottom: 484, right: 150 });
  });
});
