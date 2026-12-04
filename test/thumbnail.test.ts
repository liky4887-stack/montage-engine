import { describe, expect, it } from 'vitest';
import {
  layoutThumbText,
  pickAccentWord,
  pickThumbnailFrame,
  scoreFaceCandidate,
  THUMB_CREDIT,
  THUMB_FONT_LICENSE,
} from '../src/tools/thumbnail.js';

describe('thumbnail.layoutThumbText', () => {
  it('keeps 2 words on one line', () => {
    expect(layoutThumbText('HE LIED')).toEqual(['HE LIED']);
  });
  it('splits 3 words into 2+1 lines', () => {
    expect(layoutThumbText('I WAS BROKE')).toEqual(['I WAS', 'BROKE']);
  });
  it('splits 4 words into 2+2 lines', () => {
    expect(layoutThumbText('HE PAID ME NOTHING')).toEqual(['HE PAID', 'ME NOTHING']);
  });
  it('rejects fewer than 2 or more than 4 words', () => {
    expect(() => layoutThumbText('WOW')).toThrow(/2-4 words/);
    expect(() => layoutThumbText('one two three four five')).toThrow(/2-4 words/);
  });
  it('rejects over-long words', () => {
    expect(() => layoutThumbText('THIS ISUNCOPYRIGHTABLELONGWORD X')).toThrow(/short/);
  });
});

describe('thumbnail.pickAccentWord', () => {
  it('defaults to the last word (the payoff)', () => {
    expect(pickAccentWord('I WAS BROKE')).toBe('BROKE');
  });
  it('honours an explicit word that is in the text', () => {
    expect(pickAccentWord('HE PAID ME NOTHING', 'PAID')).toBe('PAID');
  });
  it('rejects an explicit word that is not in the text', () => {
    expect(() => pickAccentWord('I WAS BROKE', 'RICH')).toThrow(/not in text/);
  });
});

describe('thumbnail.pickThumbnailFrame', () => {
  it('prefers the biggest confident face', () => {
    const small = { t: 1, faceW: 40, faceH: 40, faceScore: 0.95 };
    const big = { t: 2, faceW: 120, faceH: 140, faceScore: 0.9 };
    expect(pickThumbnailFrame([small, big]).t).toBe(2);
  });
  it('a loud moment can lift a slightly smaller face', () => {
    const quietBig = { t: 1, faceW: 100, faceH: 100, faceScore: 0.9 };
    const loudSlightlySmaller = { t: 2, faceW: 85, faceH: 85, faceScore: 0.9, loudJumpDb: 15 };
    expect(pickThumbnailFrame([quietBig, loudSlightlySmaller]).t).toBe(2);
  });
  it('a low-confidence face loses to a smaller confident one', () => {
    const blurry = { t: 1, faceW: 200, faceH: 200, faceScore: 0.3 };
    const sharp = { t: 2, faceW: 90, faceH: 90, faceScore: 0.95 };
    expect(pickThumbnailFrame([blurry, sharp]).t).toBe(2);
  });
  it('throws with no candidates (manual pick needed)', () => {
    expect(() => pickThumbnailFrame([])).toThrow(/no face candidates/);
  });
  it('score is deterministic', () => {
    const c = { t: 0, faceW: 50, faceH: 60, faceScore: 0.8, loudJumpDb: 6 };
    expect(scoreFaceCandidate(c)).toBe(scoreFaceCandidate(c));
  });
});

describe('thumbnail credits and licence', () => {
  it('credit names every component with its licence family', () => {
    expect(THUMB_CREDIT).toMatch(/YuNet.*MIT/);
    expect(THUMB_CREDIT).toMatch(/Anton.*OFL 1\.1/);
  });
  it('font licence is recorded and forbids committing the binary', () => {
    expect(THUMB_FONT_LICENSE).toMatch(/OFL/);
    expect(THUMB_FONT_LICENSE).toMatch(/never committed/);
  });
});
