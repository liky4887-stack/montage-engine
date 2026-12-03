import { describe, expect, it } from 'vitest';
import { STYLE_PRESETS, stylePresetSchema, styleCatalog, applyStyleTemplate } from '../src/styles.js';
import { editPlanSchema } from '../src/schemas.js';

const basePlan = editPlanSchema.parse({ version: 1, sourceFiles: ['f1'] });

describe('style presets (ported from ghost-editor)', () => {
  it('all seven presets validate against the schema', () => {
    expect(Object.keys(STYLE_PRESETS).sort()).toEqual([
      'cinematic', 'clean', 'editorial', 'kinetic', 'launch', 'meme', 'pop',
    ]);
    for (const preset of Object.values(STYLE_PRESETS)) {
      expect(() => stylePresetSchema.parse(preset)).not.toThrow();
    }
  });

  it('catalog lists 7 ported presets and 18 reference-only recipes', () => {
    const catalog = styleCatalog();
    expect(catalog).toHaveLength(25);
    expect(catalog.filter((c) => c.status === 'ported')).toHaveLength(7);
    expect(catalog.filter((c) => c.status === 'reference-only')).toHaveLength(18);
  });

  it('maps ghost caption styles onto engine caption styleIds', () => {
    expect(applyStyleTemplate(basePlan, 'clean').captionStyleId).toBe('bold');
    expect(applyStyleTemplate(basePlan, 'editorial').captionStyleId).toBe('clean');
    expect(applyStyleTemplate(basePlan, 'meme').captionStyleId).toBe('karaoke');
  });

  it('turns ducking on for music presets without inventing a track', () => {
    const applied = applyStyleTemplate(basePlan, 'editorial');
    expect(applied.plan.audio.duck).toBe(true);
    expect(applied.plan.audio.musicTrackId).toBeNull();
    expect(applied.music.requested).toBe(true);
    expect(applied.music.db).toBe(-21);
    expect(applied.music.note).toContain('licensed track');
  });

  it('keeps music-free presets free of ducking and music intent', () => {
    const applied = applyStyleTemplate(basePlan, 'clean');
    expect(applied.plan.audio.duck).toBe(false);
    expect(applied.music.requested).toBe(false);
  });

  it('rejects unknown presets', () => {
    expect(() => applyStyleTemplate(basePlan, 'nope')).toThrow('unknown style preset');
  });
});
