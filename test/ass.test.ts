import { describe, expect, it } from 'vitest';
import {
  buildAss,
  hasStyledWords,
  hexToAss,
  REFERENCE_CAPTION_STYLE,
  wordFloorViolations,
  AssBuildReport,
} from '../src/tools/ass.js';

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

  it('applies the measured entrance animation when explicitly opted in', () => {
    const ass = buildAss(words, {
      baseFont: 'Montserrat',
      size: 64,
      primaryColor: '#FFFFFF',
      entrance: { fromScale: 93, settleMs: 220, accel: 0.7 },
    });
    // measured from the reference: instant appear, 93% -> 100% scale over 220ms
    expect(ass).toContain('{\\fscx93\\fscy93\\t(0,220,0.7,\\fscx100\\fscy100)}Essa');
  });

  it('emits no scale/pop animation by default (owner 2026-12-04: no pumping)', () => {
    const ass = buildAss(words, { baseFont: 'Montserrat', size: 64, primaryColor: '#FFFFFF' });
    expect(ass).not.toContain('\\fscx');
    expect(ass).not.toContain('\\t(');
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
      entrance: { fromScale: 93, settleMs: 220, accel: 0.7 },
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
    expect(ass).toContain(',,لما فعلت الخلوات'); // one tag-free body line, logical order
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
    // owner 2026-12-04 1:49 AM: words appear one by one (no dim base, no
    // scale pops); keywords appear plain, then the red label wipes over
    // them right-to-left at body size. Stacked/clip stay non-default.
    expect(REFERENCE_CAPTION_STYLE).toMatchObject({
      highlight: 'appear',
      grouping: 'phrased',
    });
    expect(REFERENCE_CAPTION_STYLE.layout).toBeUndefined();
    expect(REFERENCE_CAPTION_STYLE.keywordScale).toBeUndefined();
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
    // Keyword style carries BorderStyle 3 with the red label as OutlineColour
    expect(ass).toContain('Style: Keyword,Tinta Arabic,68,&HBEDEF6,&HBEDEF6,&H2F41C4,&H80000000,-1,0,0,0,100,100,0,0,3,18,0,2,40,40,320,1');
    // the keyword event uses the Keyword style and pops at its word start
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Keyword,,0,0,320,,{\\fscx75');
  });

  it('appear mode: one event per word at its own start, stable RTL positions, no dim base', () => {
    const rtl = [
      { word: 'لما', start: 0, end: 0.5, widthPx: 100 },
      { word: 'فعلت', start: 0.5, end: 1, widthPx: 140 },
      { word: 'الخلوات', start: 1.4, end: 2, widthPx: 180 },
    ];
    const ass = buildAss(rtl, {
      baseFont: 'thmanyah serif display',
      size: 68,
      primaryColor: '#F6DEBE',
      highlight: 'appear',
      spacePx: 30,
      marginV: 320,
    });
    // no dim base line, no clip reveal, no scale animation
    expect(ass).not.toContain('&H909090}');
    expect(ass).not.toContain('\\clip(');
    expect(ass).not.toContain('\\fscx');
    // one event per word, each starting when its word is spoken
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:02.00,Base,,0,0,0,,{\\an2\\pos(550,960)}لما');
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Base,,0,0,0,,{\\an2\\pos(400,960)}فعلت');
    expect(ass).toContain('Dialogue: 0,0:00:01.40,0:00:02.00,Base,,0,0,0,,{\\an2\\pos(210,960)}الخلوات');
  });

  it('appear mode keyword: plain word first, red label wipes in right-to-left at body size', () => {
    const rtl = [
      { word: 'ذنوب', start: 0.5, end: 1.4, style: { color: '#F6DEBE' }, widthPx: 200 },
      { word: 'الخلوات', start: 1.4, end: 2, widthPx: 180 },
    ];
    const ass = buildAss(rtl, {
      baseFont: 'thmanyah serif display',
      size: 68,
      primaryColor: '#F6DEBE',
      highlight: 'appear',
      spacePx: 30,
      marginV: 320,
      keywordLabel: { color: '#C4412F' },
    });
    // the word itself appears normally at its spoken start and stays
    expect(ass).toContain('Dialogue: 0,0:00:00.50,0:00:02.00,Base,,0,0,0,,{\\an2\\pos(465,960)}ذنوب');
    // the label arrives 250ms later, sweeping right-to-left: clip grows from
    // a zero-width sliver at the word's right edge (600-15=585..600) to the
    // full word span (385..600)
    expect(ass).toContain(
      'Dialogue: 1,0:00:00.75,0:00:02.00,Keyword,,0,0,0,,{\\an2\\pos(465,960)\\clip(579,0,580,1280)\\t(0,250,\\clip(350,0,580,1280))}ذنوب'
    );
    // Keyword style stays at body size (no keywordScale inflation)
    expect(ass).toContain('Style: Keyword,thmanyah serif display,68,');
  });

  it('appear mode without widths falls back to a plain line', () => {
    const ass = buildAss(words, {
      baseFont: 'Montserrat',
      size: 64,
      primaryColor: '#FFFFFF',
      highlight: 'appear',
    });
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:01.40,Base,,0,0,380,,Essa eh a sua');
    expect(ass).not.toContain('\\pos(');
  });
});

describe('pagination v2 page overlap trim', () => {
  it('a page never outlives the next page start, even with overlapping timings', () => {
    const words = [
      { word: 'aaaa', start: 0, end: 0.4, widthPx: 100 },
      { word: 'bbbb', start: 0.4, end: 0.8, widthPx: 100 },
      { word: 'cccc', start: 0.8, end: 1.2, widthPx: 100 },
      { word: 'dddd', start: 1.2, end: 1.75, widthPx: 100 }, // cap break; end overlaps next page
      { word: 'eeee', start: 1.7, end: 2.0, widthPx: 100 },
      { word: 'ffff', start: 2.0, end: 2.3, widthPx: 100 }, // second page has 2 words: no lone-word merge
    ];
    const ass = buildAss(words, {
      baseFont: 'Montserrat', size: 68, primaryColor: '#FFFFFF',
      highlight: 'appear', spacePx: 20, marginV: 320,
    });
    // first page's events end at 1.70 (next page start), not the word's 1.75
    expect(ass).toContain(',0:00:01.70,Base');
    expect(ass).not.toContain(',0:00:01.75,Base');
  });

  it('estimated words never get the keyword label wipe', () => {
    const words = [
      { word: 'ذنوب', start: 0.5, end: 1.4, style: { color: '#F6DEBE' }, widthPx: 200, estimated: true },
      { word: 'الخلوات', start: 1.4, end: 2, widthPx: 180 },
    ];
    const ass = buildAss(words, {
      baseFont: 'thmanyah serif display', size: 68, primaryColor: '#F6DEBE',
      highlight: 'appear', spacePx: 30, marginV: 320, keywordLabel: { color: '#C4412F' },
    });
    expect(ass).not.toContain(',Keyword,');
  });
});

describe('E1 word-duration floor (wordFloorViolations)', () => {
  const base = { baseFont: 'thmanyah serif display', size: 68, primaryColor: '#FFFFFF' };

  it('flags words shorter than the 300ms floor, with measured durations', () => {
    const v = wordFloorViolations([
      { word: 'سهله', start: 0.9, end: 1.9 },
      { word: 'يلا', start: 7.68, end: 7.9 },
    ]);
    expect(v).toEqual([{ word: 'يلا', start: 7.68, end: 7.9, durationMs: 220 }]);
  });

  it('buildAss reports violations through the report out-param', () => {
    const report: AssBuildReport = {};
    buildAss(
      [
        { word: 'خير', start: 6.5, end: 6.72 },
        { word: 'يلا', start: 7.68, end: 7.9 },
      ],
      { ...base, report }
    );
    expect(report.wordFloorViolations).toHaveLength(2);
  });

  it('respects a custom floor and the 0 kill-switch', () => {
    const words = [{ word: 'a', start: 0, end: 0.2 }];
    expect(wordFloorViolations(words, 100)).toEqual([]);
    expect(wordFloorViolations(words, 0)).toEqual([]);
    const report: AssBuildReport = {};
    buildAss(words, { ...base, wordFloorMs: 0, report });
    expect(report.wordFloorViolations).toBeUndefined();
  });
});

describe('white caption default (owner 2026-12-04)', () => {
  it('REFERENCE_CAPTION_STYLE carries white, not cream', () => {
    expect(REFERENCE_CAPTION_STYLE.primaryColor).toBe('#FFFFFF');
  });
});

describe('E5 progress overlay (opt-in)', () => {
  const base = { baseFont: 'thmanyah serif display', size: 68, primaryColor: '#FFFFFF' };
  const ws = [
    { word: 'a', start: 0, end: 1 },
    { word: 'b', start: 1, end: 2 },
  ];

  it('adds no overlay by default', () => {
    expect(buildAss(ws, base)).not.toContain('Progress');
  });

  it('emits a Progress style and stepping counter events when set', () => {
    const ass = buildAss(ws, { ...base, progress: { total: 3, everySec: 1 } });
    expect(ass).toContain('Style: Progress');
    expect(ass).toContain('Dialogue: 2,0:00:00.00,0:00:01.00,Progress,,0,0,0,,1/3');
    expect(ass).toContain('Dialogue: 2,0:00:01.00,0:00:02.00,Progress,,0,0,0,,2/3');
    expect(ass).not.toContain('3/3'); // duration ends at 2s
  });

  it('supports a custom format (e.g. Arabic)', () => {
    const ass = buildAss(ws, { ...base, progress: { total: 10, everySec: 1, format: (i, n) => `${i} من ${n}` } });
    expect(ass).toContain('1 من 10');
  });
});

describe('E6 payoff hold (opt-in)', () => {
  const base = { baseFont: 'thmanyah serif display', size: 68, primaryColor: '#FFFFFF' };
  const ws = [
    { word: 'a', start: 0, end: 0.4 },
    { word: 'b', start: 2, end: 2.4 }, // second page (gap > 0.45s)
  ];

  it('holds only the last page, only when asked', () => {
    const plain = buildAss(ws, base);
    expect(plain).toContain('0:00:02.00,0:00:02.40');
    const held = buildAss(ws, { ...base, holdLastPageMs: 2000 });
    expect(held).toContain('0:00:02.00,0:00:04.40');
    expect(held).toContain('0:00:00.00,0:00:00.40'); // first page untouched
  });
});

describe('E7 first-frame hook check', () => {
  const base = { baseFont: 'thmanyah serif display', size: 68, primaryColor: '#FFFFFF' };

  it('passes when the first word starts inside the lead-in budget', () => {
    const report: AssBuildReport = {};
    buildAss([{ word: 'a', start: 0.12, end: 0.5 }], { ...base, report });
    expect(report.hookCheck).toEqual({ firstWordStartSec: 0.12, leadInOk: true, maxLeadInSec: 0.3 });
  });

  it('flags dead air at the start without changing anything', () => {
    const report: AssBuildReport = {};
    buildAss([{ word: 'a', start: 1.2, end: 1.6 }], { ...base, report });
    expect(report.hookCheck?.leadInOk).toBe(false);
  });

  it('handles an empty word list', () => {
    const report: AssBuildReport = {};
    buildAss([], { ...base, report });
    expect(report.hookCheck?.firstWordStartSec).toBeNull();
    expect(report.hookCheck?.leadInOk).toBe(true);
  });
});

describe('buildAss activeWordPopPct (appear mode)', () => {
  const popWords = [
    { word: 'واحد', start: 0, end: 0.4, widthPx: 100, depthPx: 10 },
    { word: 'اثنان', start: 0.4, end: 0.9, widthPx: 120, depthPx: 12 },
    { word: 'ثلاثة', start: 0.9, end: 1.5, widthPx: 140, depthPx: 11 },
  ];
  const baseOpts = {
    ...REFERENCE_CAPTION_STYLE,
    baseFont: 'Montserrat',
    size: 64,
    primaryColor: '#FFFFFF',
    highlight: 'appear' as const,
    spacePx: 20,
  };

  it('splits spoken words into a scaled event plus a normal one, same anchor', () => {
    const ass = buildAss(popWords as any, { ...baseOpts, activeWordPopPct: 115 });
    const events = ass.split('\n').filter((l) => l.startsWith('Dialogue:'));
    // word 1 and 2 split (2 events each), last word spans the page: 1 event
    expect(events.length).toBe(5);
    expect(events[0]).toContain('\\fscx115\\fscy115');
    expect(events[0]).toContain('0:00:00.00,0:00:00.40');
    expect(events[1]).toContain('0:00:00.40');
    expect(events[1]).not.toContain('fscx');
    // anchors identical across the pair
    const anchor = (l: string) => l.match(/\\pos\((\d+),(\d+)\)/)![0];
    expect(anchor(events[0])).toBe(anchor(events[1]));
  });

  it('positions do not change when pop is enabled (neighbours never move)', () => {
    const plain = buildAss(popWords as any, baseOpts);
    const popped = buildAss(popWords as any, { ...baseOpts, activeWordPopPct: 115 });
    const anchors = (a: string) =>
      [...a.matchAll(/\\pos\(\d+,\d+\)/g)].map((m) => m[0]).sort();
    expect([...new Set(anchors(popped))]).toEqual([...new Set(anchors(plain))]);
  });

  it('off by default: no fscx tags without the option', () => {
    const ass = buildAss(popWords as any, baseOpts);
    expect(ass).not.toContain('fscx');
  });
});
