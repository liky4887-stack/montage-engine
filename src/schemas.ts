import { z } from 'zod';

// Characters and shapes that suggest shell text or filesystem paths.
// The AI may only produce timings, ids and prose, never commands or paths.
const SHELL_CHARS = /[;&|`$<>\\]/;
const PATH_LIKE = /(^|[\s"'(])((\/|\.\/|\.\.|~\/)|[A-Za-z]:\\)/;

function cleanString(max: number) {
  return z
    .string()
    .max(max)
    .refine((s) => !SHELL_CHARS.test(s), 'shell text is not allowed')
    .refine((s) => !PATH_LIKE.test(s), 'filesystem paths are not allowed');
}

export const editPlanSchema = z.object({
  version: z.literal(1),
  sourceFiles: z.array(z.string().max(64)).min(1).max(10),
  timeline: z
    .object({
      clips: z
        .array(
          z.object({
            sourceFile: z.string().max(64),
            in: z.number().min(0),
            out: z.number().min(0),
            track: z.number().int().min(0).max(3).default(0),
            transition: z.enum(['cut', 'fade', 'dissolve', 'burn']).default('cut'),
            // E3/#6 sound bridges (RESEARCH-DEEP.md): J-cut = this clip's audio
            // starts audioLeadMs BEFORE its picture; L-cut = this clip's audio
            // keeps running audioTrailMs AFTER its picture ends. Both default
            // to 0 (hard cut, the current behaviour); a nonzero value only
            // applies when the owner/plan sets it explicitly. Bounds keep the
            // offset inside the neighbouring clip and are validated below.
            audioLeadMs: z.number().min(0).max(2000).default(0),
            audioTrailMs: z.number().min(0).max(2000).default(0),
          })
        )
        .max(100)
        .refine((clips) => clips.every((c) => c.out > c.in), 'clip out must be after clip in'),
    })
    .default({ clips: [] }),
  zooms: z
    .array(
      z.object({
        start: z.number().min(0),
        end: z.number().min(0),
        from: z.number().min(1).max(3).default(1),
        to: z.number().min(1).max(3),
        easing: z.enum(['linear', 'easeIn', 'easeOut', 'snap']).default('linear'),
      })
    )
    .max(30)
    .default([]),
  captions: z
    .object({
      styleId: z.enum(['clean', 'bold', 'karaoke']),
      words: z
        .array(
          z.object({
            word: cleanString(40),
            start: z.number().min(0),
            end: z.number().min(0),
            // #3 (RESEARCH.md B6): timing not measured (whisper guess / SRT
            // split / unaligned forced-alignment word). Estimated words never
            // receive keyword emphasis; validated below and guarded again in
            // buildAss. They must be listed in render reports.
            estimated: z.boolean().optional(),
            // Per-keyword override (e.g. a red italic serif keyword inside a sans sentence).
            // Any styled word switches the render path from SRT to engine-built ASS.
            style: z
              .object({
                font: cleanString(60).optional(),
                color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
                italic: z.boolean().optional(),
              })
              .optional(),
          })
        )
        .max(5000)
        .default([]),
    })
    .default({ styleId: 'clean', words: [] }),
  reframe: z
    .object({
      aspect: z.enum(['9:16', '1:1', '16:9']),
      focus: z
        .array(z.object({ start: z.number().min(0), end: z.number().min(0), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }))
        .max(100)
        .default([]),
    })
    .default({ aspect: '9:16', focus: [] }),
  audio: z
    .object({
      normaliseLufs: z.number().min(-40).max(0).default(-16),
      duck: z.boolean().default(false),
      // #7 (RESEARCH.md A6): music bed level under speech, -15..-20 per the
      // study. Only used when duck is true; duck defaults to false.
      duckFloorDb: z.number().min(-40).max(0).default(-18),
      musicTrackId: z.string().max(64).nullable().default(null),
      sfx: z
        .object({
          // Short synthesized accent on selected word starts (whoosh/zap, not a metronome).
          tick: z
            .object({
              enabled: z.boolean().default(false),
              density: z.number().min(0).max(1).default(0.45),
              volumeDb: z.number().min(-40).max(0).default(-18),
              seed: z.number().int().min(0).default(1),
            })
            .default({ enabled: false, density: 0.45, volumeDb: -18, seed: 1 }),
        })
        .default({ tick: { enabled: false, density: 0.45, volumeDb: -18, seed: 1 } }),
    })
    .default({
      normaliseLufs: -16,
      duck: false,
      duckFloorDb: -18,
      musicTrackId: null,
      sfx: { tick: { enabled: false, density: 0.45, volumeDb: -18, seed: 1 } },
    }),
  overlays: z
    .array(
      z.object({
        templateId: z.enum(['lower-third-simple', 'title-fade']),
        params: z.record(z.string(), cleanString(200)).default({}),
      })
    )
    .max(10)
    .default([]),
  shotList: z
    .array(
      z.object({
        shotType: cleanString(40),
        purpose: cleanString(200),
        duration: z.number().min(0).max(600),
      })
    )
    .max(50)
    .default([]),
  notes: cleanString(2000).default(''),
});

export type EditPlan = z.infer<typeof editPlanSchema>;

export type PlanContext = {
  knownFileIds: string[];
  durations: Record<string, number>;
  maxDuration: number;
};

// Ranges are banned because in/out times must land inside real media.
const BANNED_RANGE_KEYS = new Set(['in', 'out', 'start', 'end', 'duration']);

export function validateEditPlan(raw: unknown, ctx: PlanContext): { ok: true; plan: EditPlan } | { ok: false; errors: string[] } {
  const parsed = editPlanSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`) };
  }
  const plan = parsed.data;
  const errors: string[] = [];

  for (const id of plan.sourceFiles) {
    if (!ctx.knownFileIds.includes(id)) errors.push(`unknown source file id: ${id}`);
  }
  if (plan.audio.duck) {
    if (!plan.audio.musicTrackId) errors.push('audio.duck requires a musicTrackId');
    else if (!ctx.knownFileIds.includes(plan.audio.musicTrackId)) errors.push(`unknown music track id: ${plan.audio.musicTrackId}`);
  }
  for (const clip of plan.timeline.clips) {
    if (!ctx.knownFileIds.includes(clip.sourceFile)) errors.push(`unknown clip source: ${clip.sourceFile}`);
    const dur = ctx.durations[clip.sourceFile];
    if (dur !== undefined) {
      if (clip.in < 0 || clip.out > dur + 0.05) errors.push(`clip ${clip.in}-${clip.out} exceeds duration ${dur}`);
    }
    if (clip.out - clip.in > ctx.maxDuration) errors.push(`clip longer than ${ctx.maxDuration}s`);
  }
  for (const word of plan.captions.words) {
    if (word.end <= word.start) errors.push(`caption word "${word.word}" has bad timing`);
    // #3: keyword emphasis on an estimated-timing word is never allowed.
    if (word.estimated && word.style && (word.style.font || word.style.color || word.style.italic)) {
      errors.push(`caption word "${word.word}" is estimated and must not carry keyword emphasis`);
    }
  }
  {
    // #6/E3 sound-bridge bounds: the lead/trail must stay inside the
    // neighbouring material, and offsets only make sense on hard cuts.
    const clips = [...plan.timeline.clips].sort((a, b) => a.in - b.in);
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      const durMs = (c.out - c.in) * 1000;
      if (c.audioLeadMs > 0) {
        if (c.transition !== 'cut') errors.push('audioLeadMs requires a hard cut transition');
        if (i === 0) errors.push('audioLeadMs on the first clip has no previous picture to play under');
        if (c.audioLeadMs >= durMs) errors.push('audioLeadMs must be shorter than its clip');
        if (c.in - c.audioLeadMs / 1000 < 0) errors.push('audioLeadMs reaches before the source start');
      }
      if (c.audioTrailMs > 0) {
        if (c.transition !== 'cut') errors.push('audioTrailMs requires a hard cut transition');
        if (i === clips.length - 1) errors.push('audioTrailMs on the last clip has no next picture to play under');
        if (c.audioTrailMs >= durMs) errors.push('audioTrailMs must be shorter than its clip');
      }
    }
    const anyBridge = clips.some((c) => c.audioLeadMs > 0 || c.audioTrailMs > 0);
    if (anyBridge && clips.some((c) => c.transition !== 'cut')) {
      errors.push('sound-bridge offsets cannot be combined with transitions in Phase A');
    }
  }
  {
    const zs = [...plan.zooms].sort((a, b) => a.start - b.start);
    for (let i = 0; i < zs.length; i++) {
      if (zs[i].end <= zs[i].start) errors.push(`zoom ${i} ends before it starts`);
      if (i > 0 && zs[i].start < zs[i - 1].end) errors.push('zooms must not overlap');
    }
  }
  for (const shot of plan.shotList) {
    for (const [key, value] of Object.entries(shot)) {
      if (BANNED_RANGE_KEYS.has(key) && typeof value === 'string' && (SHELL_CHARS.test(value) || PATH_LIKE.test(value))) {
        errors.push(`shotList.${key} contains forbidden text`);
      }
    }
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, plan };
}
