import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  assertDeliveryReady,
  compareCaptionWords,
  matchSequences,
  nearestAsrWord,
  normalizeArabic,
  verdict,
  type VerifyReport,
} from '../src/tools/verifyCaptions.js';

describe('verifyCaptions.normalizeArabic', () => {
  it('strips diacritics and unifies alef/ya forms for comparison', () => {
    expect(normalizeArabic('الْحَمْدُ لِلَّهِ')).toBe('الحمد لله');
    expect(normalizeArabic('أُوتِي')).toBe('اوتي');
    expect(normalizeArabic('عَلَى')).toBe('علي');
    expect(normalizeArabic('شُكْرًا،')).toBe('شكرا');
  });
});

describe('verifyCaptions.matchSequences', () => {
  it('matches caption words to ASR words despite insertions', () => {
    const m = matchSequences(['ا', 'ب', 'ج', 'د'], ['ا', 'ب', 'اكثر', 'ج', 'د']);
    expect(m).toEqual([0, 1, 3, 4]);
  });
  it('marks caption words the ASR did not say as -1', () => {
    const m = matchSequences(['ا', 'بدل', 'ج'], ['ا', 'اخر', 'ج']);
    expect(m[0]).toBe(0);
    expect(m[1]).toBe(-1);
    expect(m[2]).toBe(2);
  });
});

describe('verifyCaptions.nearestAsrWord', () => {
  it('finds the closest ASR word inside the tolerance', () => {
    const near = nearestAsrWord(
      { word: 'x', start: 5, end: 5.4 },
      [{ word: 'y', start: 5.3, end: 5.7 }],
      0.6
    );
    expect(near?.word).toBe('y');
    expect(nearestAsrWord({ word: 'x', start: 5, end: 5.4 }, [{ word: 'y', start: 7, end: 7.4 }], 0.6)).toBeNull();
  });
});

describe('verifyCaptions.compareCaptionWords', () => {
  const caption = [
    { word: 'الحمد', start: 0, end: 0.4 },
    { word: 'لله', start: 0.4, end: 0.8 },
    { word: 'معافية', start: 0.8, end: 1.3 },
  ];
  const asrSame = [
    { word: 'الحمد', start: 0.05, end: 0.45 },
    { word: 'لله', start: 0.45, end: 0.8 },
    { word: 'معافية', start: 0.85, end: 1.3 },
  ];
  const alignedOk = caption.map((w) => ({ ...w }));

  it('passes clean words with small drift', () => {
    const { blocks, drift } = compareCaptionWords(caption, asrSame, alignedOk);
    expect(blocks).toEqual([]);
    expect(drift.map((d) => d.driftMs)).toEqual([0, 0, 0]);
  });

  it('blocks an ASR mismatch and reports what was heard', () => {
    const asrDiff = [...asrSame.slice(0, 2), { word: 'ومنك', start: 0.85, end: 1.3 }];
    const { blocks } = compareCaptionWords(caption, asrDiff, alignedOk);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].word).toBe('معافية');
    expect(blocks[0].reasons).toContain('asr-mismatch');
    expect(blocks[0].heardAs).toBe('ومنك');
    expect(verdict(blocks)).toBe(false);
  });

  it('blocks alignment-estimated words and excess drift', () => {
    const aligned = caption.map((w, i) => ({
      ...w,
      start: w.start + (i === 1 ? 0.4 : 0),
      ...(i === 2 ? { estimated: true as const } : {}),
    }));
    const { blocks, drift } = compareCaptionWords(caption, asrSame, aligned);
    const byIdx = Object.fromEntries(blocks.map((b) => [b.index, b]));
    expect(byIdx[1].reasons).toContain('drift>250ms');
    expect(byIdx[1].driftMs).toBe(400);
    expect(byIdx[2].reasons).toContain('alignment-estimated');
    expect(drift[1].driftMs).toBe(400);
  });

  it('owner-approved words stop blocking but stay listed with evidence', () => {
    const asrDiff = [...asrSame.slice(0, 2), { word: 'ومنك', start: 0.85, end: 1.3 }];
    const { blocks } = compareCaptionWords(caption, asrDiff, alignedOk, {
      ownerApproved: { words: ['معافية'], evidence: 'owner confirmed 2026-12-04' },
    });
    expect(blocks).toHaveLength(1);
    expect(blocks[0].approvedByOwner).toBe('owner confirmed 2026-12-04');
    expect(verdict(blocks)).toBe(true);
  });
});

describe('verifyCaptions.assertDeliveryReady', () => {
  const base: VerifyReport = {
    pass: false,
    captionWords: 1,
    asrWords: 1,
    blocks: [{ word: 'x', index: 0, reasons: ['asr-mismatch'], heardAs: 'y' }],
    drift: [],
    asrText: '',
    alignmentWarnings: [],
    credit: 'FastConformer Arabic by NVIDIA (CC-BY-4.0)',
  };
  it('throws with the block list when verification fails', () => {
    expect(() => assertDeliveryReady(base)).toThrowError(/BLOCKS delivery/);
    expect(() => assertDeliveryReady(base)).toThrowError(/#0 x: asr-mismatch \(heard as: y\)/);
  });
  it('passes when every block is owner-approved', () => {
    expect(() =>
      assertDeliveryReady({ ...base, pass: true, blocks: [{ ...base.blocks[0], approvedByOwner: 'note' }] })
    ).not.toThrow();
  });
});

describe('video 4 verified reference sample', () => {
  const fx = JSON.parse(
    readFileSync(fileURLToPath(new URL('./fixtures/video4-verified.json', import.meta.url)), 'utf8')
  );
  it('records the owner-confirmed published text', () => {
    const text = fx.words.map((w: { word: string }) => normalizeArabic(w.word)).join(' ');
    expect(text).toBe(
      'الحمد لله الذي من علي فافضل واعطاني فاجزل اللهم لك الحمد شكرا ولك المن فضلا اللهم ما اصبح بي من نعمه او باحد من خلقك فمنك وحدك لا شريك لك فلك الحمد ولك الشكر'.replace(/نعمه/, 'نعمة')
    );
  });
  it('carries the owner approval list matching the estimated words', () => {
    const estimated = fx.words.filter((w: { estimated?: boolean }) => w.estimated).map((w: { word: string }) => w.word);
    expect([...estimated].sort()).toEqual([...fx.ownerApproved.words].sort());
    expect(fx.confirmedBy).toContain('2026-12-04');
  });
  it('verifies clean against itself: same words as ASR and alignment input', () => {
    const words = fx.words;
    const aligned = words.map((w: { word: string; start: number; end: number }) => ({ ...w }));
    const { blocks } = compareCaptionWords(words, words, aligned, {
      ownerApproved: fx.ownerApproved,
    });
    // with the words themselves as "ASR output", every block must be owner-approved
    expect(verdict(blocks)).toBe(true);
    for (const b of blocks) expect(b.approvedByOwner).toBeTruthy();
  });
});
