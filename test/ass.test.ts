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

  it('clip highlight reveals each word at its snapped start time, RTL order intact', () => {
    const rtl = [
      { word: 'لما', start: 0, end: 0.5, widthPx: 100 },
      { word: 'فعلت', start: 0.5, end: 1, widthPx: 140 },
      { word: 'الخلوات', start: 1.4, end: 2, widthPx: 180 },
    ];
    const ass = buildAss(rtl, {
      baseFont: 'Tinta Arabic',
      size: 68,
      primaryColor: '#FFFFFF',
      layout: 'stacked',
      highlight: 'clip',
      spacePx: 30,
      marginV: 320,
    });
    // one dim base event carrying the full line in logical order, tag-free body
    expect(ass).toContain('{\\1c&H909090}');
    expect(ass).toContain('لما فعلت الخلوات');
    // no \k anywhere, no mid-line tags inside the body text
    expect(ass).not.toContain('\\k');
    // one reveal event per word, each starting when its word is spoken
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:02.00,Base,,0,0,320,,{\\1c&HFFFFFF\\clip(');
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Base,,0,0,320,,{\\1c&HFFFFFF\\clip(');
    expect(ass).toContain('Dialogue: 0,0:00:01.40,0:00:02.00,Base,,0,0,320,,{\\1c&HFFFFFF\\clip(');
    // total width 100+140+180+2*30 = 480, right edge 360+240 = 600.
    // reveal 0 (first word spoken) covers from word0 left edge - half space: 600-100-15 = 485
    expect(ass).toContain('\\clip(485,0,615,1280)');
    // reveal 2 covers the whole line: left edge of last word minus half space = 600-100-30-140-30-180-15 = 105
    expect(ass).toContain('\\clip(105,0,615,1280)');
  });

  it('clip highlight without widths falls back to a plain bright line', () => {
    const ass = buildAss(words, {
      baseFont: 'Montserrat',
      size: 64,
      primaryColor: '#FFFFFF',
      layout: 'stacked',
      highlight: 'clip',
    });
    expect(ass).not.toContain('\\clip');
    expect(ass).not.toContain('&H909090}');
  });

  it('highlight off keeps the plain body and primary-as-secondary style', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).not.toContain('\\clip');
    expect(ass).toContain('Style: Base,Montserrat,64,&HFFFFFF,&HFFFFFF');
  });

  it('REFERENCE_CAPTION_STYLE carries the owner-mandated defaults', () => {
    expect(REFERENCE_CAPTION_STYLE).toMatchObject({
      layout: 'stacked',
      highlight: 'clip',
      grouping: 'phrased',
    });
    expect(REFERENCE_CAPTION_STYLE.size).toBeGreaterThanOrEqual(64);
    // owner correction 2026-12-04 1:26 AM: below the middle, about 25% of
    // frame height up from the bottom (centre ~75% down from top)
    expect(REFERENCE_CAPTION_STYLE.marginV).toBeGreaterThanOrEqual(280);
    expect(REFERENCE_CAPTION_STYLE.marginV).toBeLessThanOrEqual(360);
  });

  it('keyword label draws a red vector underlay under the keyword text', () => {
    const rtl = [
      { word: 'لما', start: 0, end: 0.5, widthPx: 100 },
      { word: 'ذنوب', start: 0.5, end: 1.4, style: { color: '#F6DEBE' }, widthPx: 360 },
      { word: 'الخلوات', start: 1.4, end: 2, widthPx: 180 },
    ];
    const ass = buildAss(rtl, {
      baseFont: 'Tinta Arabic',
      size: 68,
      primaryColor: '#F6DEBE',
      layout: 'stacked',
      keywordLabel: { color: '#C4412F' },
      marginV: 320,
    });
    // red fill (#C4412F -> &H2F41C4) on a \p1 drawing, starting with the keyword
    expect(ass).toContain('\\p1\\bord0\\shad0\\1c&H2F41C4');
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Base,,0,0,0,,{\\pos(360,');
    // label event comes before the keyword text event (rendered under it)
    const labelIdx = ass.indexOf('\\p1\\bord0');
    const kwIdx = ass.indexOf('}ذنوب{');
    expect(labelIdx).toBeGreaterThan(-1);
    expect(kwIdx).toBeGreaterThan(labelIdx);
  });
});
