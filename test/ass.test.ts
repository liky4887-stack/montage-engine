import { describe, expect, it } from 'vitest';
import { buildAss, hasStyledWords, hexToAss } from '../src/tools/ass.js';

const words = [
  { word: 'Essa', start: 0, end: 0.3 },
  { word: 'eh', start: 0.3, end: 0.5 },
  { word: 'a', start: 0.5, end: 0.6 },
  { word: 'sua', start: 0.6, end: 0.9 },
  { word: 'desculpa', start: 0.9, end: 1.4, style: { font: 'Playfair Display', color: '#FF0000', italic: true } },
];

describe('ASS builder (multi-font captions)', () => {
  it('converts RGB hex to ASS BGR', () => {
    expect(hexToAss('#FF0000')).toBe('&H0000FF');
    expect(hexToAss('#FFD23F')).toBe('&H3FD2FF');
  });

  it('detects styled words', () => {
    expect(hasStyledWords(words)).toBe(true);
    expect(hasStyledWords(words.slice(0, 4))).toBe(false);
    expect(hasStyledWords([])).toBe(false);
  });

  it('emits a valid ASS file with inline keyword overrides', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).toContain('[V4+ Styles]');
    expect(ass).toContain('Style: Base,Montserrat,64,&HFFFFFF');
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:01.40,Base,,0,0,0,,');
    expect(ass).toContain('{\\fnPlayfair Display\\i1\\1c&H0000FF}desculpa{\\fnMontserrat\\i0\\1c&HFFFFFF}');
    expect(ass).toContain('PlayResX: 720');
    expect(ass).toContain('MarginL, MarginR, MarginV');
  });

  it('applies the measured entrance animation to every cue', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    // measured from the reference: instant appear, 93% -> 100% scale over 220ms
    expect(ass).toContain('{\\fscx93\\fscy93\\t(0,220,0.7,\\fscx100\\fscy100)}Essa');
  });

  it('strips ASS control characters from word text', () => {
    const evil = [{ word: 'te{xt', start: 0, end: 1, style: { font: 'Ev}il' } }];
    const ass = buildAss(evil, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).toContain('text');
    expect(ass).not.toContain('te{xt');
    expect(ass).toContain('\\fnEvil');
  });
});
