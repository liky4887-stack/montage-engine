import { describe, expect, it } from 'vitest';
import { parseSilenceDetect, planPauseSurgery } from '../src/tools/pauses.js';

const STDERR = [
  '[silencedetect @ 0x55] silence_start: 4.06',
  '[silencedetect @ 0x55] silence_end: 4.8 | silence_duration: 0.74',
  'frame= 100',
  '[silencedetect @ 0x55] silence_start: 9.0',
  '[silencedetect @ 0x55] silence_end: 9.3 | silence_duration: 0.3',
].join('\n');

describe('parseSilenceDetect (E2)', () => {
  it('pairs starts and ends into silences', () => {
    expect(parseSilenceDetect(STDERR)).toEqual([
      { start: 4.06, end: 4.8, durationSec: 0.74 },
      { start: 9.0, end: 9.3, durationSec: 0.3 },
    ]);
  });
});

describe('planPauseSurgery (E2)', () => {
  it('shortens dead air to 0.2s and skips short gaps', () => {
    const a = planPauseSurgery(parseSilenceDetect(STDERR));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ action: 'shorten', toSec: 0.2 });
  });

  it('keeps a working pause before a keyword', () => {
    const a = planPauseSurgery([{ start: 4.06, end: 4.8, durationSec: 0.74 }], { keywordStartsSec: [5.0] });
    // 0.74s > keepPre 0.6, so it trims to the landing beat rather than keeping all of it
    expect(a[0]).toMatchObject({ action: 'shorten', toSec: 0.6, reason: expect.stringContaining('keyword') });
  });

  it('keeps a short-enough pre-keyword pause untouched', () => {
    const a = planPauseSurgery([{ start: 4.3, end: 4.8, durationSec: 0.5 }], { keywordStartsSec: [5.0] });
    expect(a[0]).toMatchObject({ action: 'keep' });
  });
});
