# Renderer decision (Phase B spike): ffmpeg first, HyperFrames optional

Date: 2026-12-04. Status: decided for Phase B, revisit after on-device validation.

## Options

1. **ffmpeg via the vendored claude-ffmpeg-skill tools** (MIT, `tools/`).
   Cut, fit, captions, loudness already map `EditPlan -> commands`
   (`src/tools/editPlanToCommands.ts`). Runs on Termux today with the ffmpeg
   the phone already has. No new dependencies.
2. **HyperFrames** (Apache-2.0, vendored in montage-studio, upstream
   commit recorded in the montage-studio README). HTML/CSS compositions
   rendered through headless Chromium. Would unlock the 18 ghost-editor
   recipe styles, which are HTML/CSS builders.

## Decision

**Default renderer: ffmpeg.** Reasons:

- Zero new runtime dependencies; every shipped EditPlan feature (cut, reframe,
  captions, loudness) is already implemented and tested through it.
- HyperFrames needs Node >= 22.19 and a working headless Chromium on-device.
  That is unproven on the owner's Termux setup, and a renderer that cannot
  launch on the phone is dead weight in the shipped pipeline.

## HyperFrames adoption gate

HyperFrames ships only if all of these pass on the owner's device:

1. `hyperframes --version` runs on the phone's Node (>= 22.19).
2. A headless Chromium render of a 10s test composition completes on-device.
3. Render time for a 30s 1080x1920 composition stays within 3x the ffmpeg path.

`src/capabilities.ts` probes for the binary and reports it under
`features.hyperframes`. `renderer` stays `ffmpeg` until the gate passes and the
owner approves the switch. Recipe styles in `src/styles.ts` remain
`reference-only` until then.

## Remotion note

Remotion's company licence applies above 3 employees; it is not vendored and
not used anywhere in the pipeline. No action needed.
