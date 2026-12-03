import { z } from 'zod';
import type { EditPlan } from './schemas.js';

// Style templates ported from ghost-editor (MIT, https://github.com/Rhyzes/ghost-editor,
// vendored in montage-studio under skills/ghost-editor, upstream commit 62081bad4f).
// The seven presets below are data ports of ghost-editor/styles/*.json. The 18 recipe
// styles are catalogued as reference-only: their builders are HTML/CSS generators that
// need a browser renderer (see docs/renderer-decision.md) and are not ported.

export const stylePresetSchema = z.object({
  about: z.string(),
  brand: z.object({
    accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    accentDark: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    ink: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
    capSize: z.number().int().min(24).max(120),
    font: z.string().max(60),
    mono: z.string().max(60).optional(),
    serif: z.string().max(60).optional(),
    kineticBg: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  }),
  captions: z.object({
    style: z.enum(['clean', 'editorial', 'house']),
    group: z.number().int().min(1).max(6),
    y: z.number().int().min(0).max(2200),
    size: z.number().int().optional(),
    upper: z.boolean().optional(),
    keywordStyle: z.string().max(40).optional(),
  }),
  sfxProfile: z.enum(['restrained', 'standard', 'rich']),
  music: z.object({ id: z.string().max(40), db: z.number().min(-40).max(0) }).nullable(),
  look: z.object({ vignette: z.number().min(0).max(1).optional() }).passthrough(),
  scenes: z.record(z.string(), z.unknown()).optional(),
  matte: z.boolean().optional(),
});

export type StylePreset = z.infer<typeof stylePresetSchema>;

export const STYLE_PRESETS: Record<string, StylePreset> = {
  clean: {
    about: 'Business talking head: bold mixed-case captions with one keyword colour, punch-in snaps, rare cards, few sounds, no music.',
    brand: { accent: '#FFD23F', accentDark: '#E0B400', ink: '#111111', capSize: 64, font: 'Montserrat' },
    captions: { style: 'clean', group: 3, y: 1200 },
    sfxProfile: 'restrained',
    music: null,
    look: {},
  },
  editorial: {
    about: 'Editorial motion: lowercase blur-in captions, tilted accent pill tags, highlight wipes, full-screen scenes, dark ambient bed.',
    brand: { accent: '#D13F34', accentDark: '#B93026', ink: '#262626', capSize: 58, font: 'Montserrat' },
    captions: { style: 'editorial', group: 3, y: 1180 },
    sfxProfile: 'standard',
    music: { id: 'auto', db: -21 },
    look: {},
  },
  meme: {
    about: 'Meme energy: outline captions, reaction memes and emoji, chips and big cards, punchy reaction sounds.',
    brand: { accent: '#FFD166', accentDark: '#E0A800', ink: '#111111', capSize: 60, font: 'Montserrat' },
    captions: { style: 'house', group: 3, size: 60, y: 1200 },
    sfxProfile: 'rich',
    music: null,
    look: {},
  },
  cinematic: {
    about: 'Cinematic doc: film look (grade, grain, vignette), black-and-white B-roll stills with slow pushes, editorial captions whose keywords turn into a glowing serif italic, drone bed, few but heavy sounds.',
    brand: { accent: '#E7C27A', accentDark: '#B8914A', ink: '#EDE6DA', capSize: 56, font: 'Montserrat', serif: 'Playfair Display' },
    captions: { style: 'editorial', group: 3, y: 1200, keywordStyle: 'serif' },
    scenes: {
      image: { grade: 'grayscale(1) contrast(1.15) brightness(0.92)' },
      sentence: { bg: '#0f0f10' },
    },
    sfxProfile: 'restrained',
    music: { id: 'auto', db: -19 },
    look: { grade: 'contrast(1.06) saturate(0.82) brightness(0.97)', grain: 0.07, vignette: 0.45 },
  },
  launch: {
    about: 'Product launch: dark UI windows with typed prompts, phone frames, cursor clicks, glitch transitions, violet accent.',
    brand: { accent: '#7C5CFF', accentDark: '#5B3EE6', ink: '#0E0E12', capSize: 58, font: 'Montserrat', mono: 'JetBrains Mono' },
    captions: { style: 'editorial', group: 3, y: 1180 },
    scenes: { default_in: 'glitch' },
    sfxProfile: 'standard',
    music: { id: 'auto', db: -20 },
    look: { vignette: 0.2 },
  },
  kinetic: {
    about: 'Kinetic type: full-screen word-by-word typography, gliding camera, keywords big in the accent, percussive bed.',
    brand: { accent: '#FF5A1F', accentDark: '#D9440F', ink: '#141414', capSize: 60, font: 'Montserrat', kineticBg: '#FFE14D' },
    captions: { style: 'editorial', group: 3, y: 1180 },
    sfxProfile: 'standard',
    music: { id: 'auto', db: -20 },
    look: {},
  },
  pop: {
    about: 'Pop magazine: giant condensed display words behind the speaker, uppercase captions with hot colour box on keywords.',
    brand: { accent: '#FF2E88', accentDark: '#D1106A', ink: '#111111', capSize: 56, font: 'Unbounded' },
    captions: { style: 'editorial', group: 3, y: 1200, upper: true },
    matte: true,
    sfxProfile: 'standard',
    music: { id: 'auto', db: -20 },
    look: {},
  },
};

// The 18 ghost-editor recipe styles: catalogued, not ported. Their builders emit
// HTML/CSS and require a browser renderer, which montage-engine does not ship.
export const RECIPE_STYLES = [
  'caption-news', 'clean-os', 'data-story', 'explainer-vector', 'halftone-dossier',
  'hologram-hud', 'kinetic-doc', 'news-package', 'pov-montage', 'product-page',
  'result-podcast', 'seoul-list', 'stan-style', 'step-deck', 'swiss-grid',
  'tactile-paper', 'telestrator', 'whiteboard',
] as const;

export type StyleCatalogEntry = {
  id: string;
  kind: 'preset' | 'recipe';
  status: 'ported' | 'reference-only';
  source: string;
};

export function styleCatalog(): StyleCatalogEntry[] {
  const presets = Object.keys(STYLE_PRESETS).map((id) => ({
    id, kind: 'preset' as const, status: 'ported' as const,
    source: 'ghost-editor/styles/' + id + '.json',
  }));
  const recipes = RECIPE_STYLES.map((id) => ({
    id, kind: 'recipe' as const, status: 'reference-only' as const,
    source: 'ghost-editor/recipes/' + id + '/',
  }));
  return [...presets, ...recipes];
}

// The reference video's look, measured 2026-12-04 (/downloads/video-9e9b42aa.mp4):
// bold sans base captions, red italic serif keyword, instant-appear entrance
// with 93%->100% scale over ~220ms, descending whoosh accents on some word
// starts, slow zoom rhythm, -14 LUFS. Reproducible with the cinematic preset
// plus these exact parameters.
export const REFERENCE_LOOK = {
  presetId: 'cinematic',
  captions: {
    baseFont: 'Montserrat',
    size: 64,
    primaryColor: '#FFFFFF',
    marginV: 380, // ~60% of a 1280-tall frame, where the reference captions sit
    entrance: { fromScale: 93, settleMs: 220, accel: 0.7 },
    keyword: { color: '#FF0000', italic: true, font: 'Playfair Display' },
  },
  sfx: { tick: { enabled: true, density: 0.45, volumeDb: -18 } },
  zoom: { beatSec: 1.4, depth: 0.18 },
  loudness: { lufs: -14 },
} as const;

// Engine caption styles are clean | bold | karaoke (see schemas.ts). Ghost caption
// styles map onto them: clean (keyword-colour pop) -> bold, editorial (quiet
// lowercase) -> clean, house (meme outline) -> karaoke.
const CAPTION_STYLE_MAP: Record<StylePreset['captions']['style'], EditPlan['captions']['styleId']> = {
  clean: 'bold',
  editorial: 'clean',
  house: 'karaoke',
};

export type AppliedStyle = {
  plan: EditPlan;
  presetId: string;
  captionStyleId: EditPlan['captions']['styleId'];
  wordsPerCue: number;
  sfxProfile: StylePreset['sfxProfile'];
  // Music intent is recorded, never invented: a preset with music.id 'auto' sets
  // ducking on and leaves musicTrackId null until a real track id is chosen.
  music: { requested: boolean; db: number | null; note: string | null };
};

export function applyStyleTemplate(plan: EditPlan, presetId: string): AppliedStyle {
  const preset = STYLE_PRESETS[presetId];
  if (!preset) throw new Error(`unknown style preset: ${presetId}`);
  const captionStyleId = CAPTION_STYLE_MAP[preset.captions.style];
  const next: EditPlan = {
    ...plan,
    captions: { ...plan.captions, styleId: captionStyleId },
    audio: {
      ...plan.audio,
      duck: preset.music ? true : plan.audio.duck,
    },
  };
  return {
    plan: next,
    presetId,
    captionStyleId,
    wordsPerCue: preset.captions.group,
    sfxProfile: preset.sfxProfile,
    music: preset.music
      ? { requested: true, db: preset.music.db, note: preset.music.id === 'auto' ? 'preset wants auto-selected music; pick a licensed track id' : null }
      : { requested: false, db: null, note: null },
  };
}
