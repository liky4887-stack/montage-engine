import { describe, expect, it } from 'vitest';
import { buildAss, hasStyledWords, hexToAss, REFERENCE_CAPTION_STYLE } from '../src/tools/ass.js';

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

  it('pre-reverses plain runs in RTL cues with styled keywords (libass run-split workaround)', () => {
    // libass splits a line at mid-line override tags and then emits words
    // inside each resulting run in logical order; run order is still RTL.
    // buildAss compensates by pre-reversing words within each plain run.
    const rtl = [
      { word: 'لما', start: 0, end: 0.5 },
      { word: 'فعلت', start: 0.5, end: 1 },
      { word: 'ذنوب', start: 1, end: 1.4, style: { font: 'Noto Naskh Arabic', color: '#FF3B30' } },
      { word: 'الخلوات', start: 1.4, end: 2 },
    ];
    const ass = buildAss(rtl, { baseFont: 'Noto Kufi Arabic', size: 52, primaryColor: '#FFFFFF' });
    // plain run "لما فعلت" must be emitted pre-reversed as "فعلت لما";
    // the styled keyword keeps its inline overrides untouched.
    expect(ass).toContain('فعلت لما {\\fnNoto Naskh Arabic\\1c&H303BFF}ذنوب{\\fnNoto Kufi Arabic\\1c&HFFFFFF} الخلوات');
    expect(ass).not.toContain('لما فعلت {');
  });

  it('leaves unstyled RTL cues in logical order (libass shapes them correctly)', () => {
    const rtl = [
      { word: 'لو', start: 0, end: 0.5 },
      { word: 'اتقيت', start: 0.5, end: 1 },
      { word: 'الله', start: 1, end: 1.5 },
    ];
    const ass = buildAss(rtl, { baseFont: 'Noto Kufi Arabic', size: 52, primaryColor: '#FFFFFF' });
    expect(ass).toContain('لو اتقيت الله');
  });

  it('stacked layout puts each keyword in its own event at keywordScale size with a pop entrance', () => {
    const ass = buildAss(words, {
      baseFont: 'Montserrat',
      size: 64,
      primaryColor: '#FFFFFF',
      layout: 'stacked',
      keywordScale: 2.5,
    });
    // two events: body above (MarginV 380 + 216 for the 160pt keyword line),
    // keyword below with its own 75% -> 100% pop at 64 * 2.5 = 160pt
    expect(ass).toContain(',596,,{\\fscx93\\fscy93\\t(0,220,0.7,\\fscx100\\fscy100)}Essa eh a sua');
    expect(ass).toContain(',380,,{\\fscx75\\fscy75\\t(0,260,0.6,\\fscx100\\fscy100)}{\\fs160\\fnPlayfair Display\\i1\\1c&H0000FF}desculpa{\\fs64\\fnMontserrat\\i0\\1c&HFFFFFF}');
  });

  it('stacked layout defaults keywordScale to 2.4', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 50, primaryColor: '#FFFFFF', layout: 'stacked' });
    expect(ass).toContain('\\fs120'); // 50 * 2.4
  });

  it('stacked RTL cues keep the body event tag-free in logical order', () => {
    // the body event carries no override tags in stacked mode, so libass
    // shapes it correctly; only single-line mode needs the pre-reversal hack
    const rtl = [
      { word: 'لما', start: 0, end: 0.5 },
      { word: 'فعلت', start: 0.5, end: 1 },
      { word: 'ذنوب', start: 1, end: 1.4, style: { font: 'Noto Naskh Arabic', color: '#FF3B30' } },
      { word: 'الخلوات', start: 1.4, end: 2 },
    ];
    const ass = buildAss(rtl, { baseFont: 'Noto Kufi Arabic', size: 52, primaryColor: '#FFFFFF', layout: 'stacked' });
    expect(ass).toContain('}لما فعلت الخلوات'); // one tag-free body line, logical order
    expect(ass).toContain('{\\fs125\\fnNoto Naskh Arabic\\1c&H303BFF}ذنوب{\\fs52\\fnNoto Kufi Arabic\\1c&HFFFFFF}');
    expect(ass).not.toContain('فعلت لما');
    expect(ass).not.toContain('\\N'); // separate events, no in-event line breaks
  });

  it('single-line layout stays the default', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).not.toContain('\\N');
  });

  it('karaoke mode highlights each word at its snapped start time', () => {
    const ass = buildAss(words, {
      baseFont: 'Montserrat',
      size: 64,
      primaryColor: '#FFFFFF',
      layout: 'stacked',
      karaoke: true,
    });
    // \k centiseconds from previous word start: Essa 0, eh +30, a +20, sua +10
    expect(ass).toContain('{\\k0}Essa {\\k30}eh {\\k20}a {\\k10}sua');
    // unspoken words sit in the dim secondary colour
    expect(ass).toContain('&H909090');
    // the keyword event starts when its word is spoken, not at cue start
    expect(ass).toContain('Dialogue: 0,0:00:00.90,0:00:01.40,Base,,0,0,380,,{\\fscx75');
  });

  it('karaoke off keeps the plain body and primary-as-secondary style', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).not.toContain('\\k0');
    expect(ass).toContain('Style: Base,Montserrat,64,&HFFFFFF,&HFFFFFF');
  });

  it('REFERENCE_CAPTION_STYLE carries the owner-mandated defaults', () => {
    expect(REFERENCE_CAPTION_STYLE).toMatchObject({
      layout: 'stacked',
      karaoke: true,
      grouping: 'phrased',
    });
    expect(REFERENCE_CAPTION_STYLE.size).toBeGreaterThanOrEqual(64);
    // owner correction 2026-12-04 1:26 AM: below the middle, about 25% of
    // frame height up from the bottom (centre ~75% down from top)
    expect(REFERENCE_CAPTION_STYLE.marginV).toBeGreaterThanOrEqual(280);
    expect(REFERENCE_CAPTION_STYLE.marginV).toBeLessThanOrEqual(360);
  });
});
