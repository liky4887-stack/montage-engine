import path from 'node:path';
import type { EditPlan } from '../schemas.js';
import { ToolCommand, toolCommand } from './registry.js';
import { wordsToSrt } from './srt.js';
import { buildAss, hasStyledWords, type AssOptions } from './ass.js';
import { selectTicks, buildTickMixFilter } from '../pipeline/tickSfx.js';
import { buildZoomFilter } from '../pipeline/zooms.js';
import { buildSoundBridgeCutFilter } from '../pipeline/soundBridge.js';
import { duckSegments, buildDuckVolumeExpression } from './ducking.js';

// Maps a validated EditPlan to an ordered list of vendored-tool commands.
// Pure function: no ffmpeg, no filesystem writes. The runner (Phase B) executes
// the commands with execFile and writes the SRT to srtPath first.
//
// Phase A scope: one source file per plan. Multi-source timelines land in
// Phase B with the join tool.

export type PlanInputs = {
  // Absolute media path per EditPlan source file id (ids come from validateEditPlan's ctx).
  inputs: Record<string, string>;
  // Directory the job's intermediate and final files go to.
  outputDir: string;
  jobId: string;
  // Caption typography for the ASS path (from the applied style template).
  captionStyle?: Partial<AssOptions>;
  // Pixel size of the fit stage output; used to restore size after zoom crops.
  outputSize?: { w: number; h: number };
};

export type PlanCommands = {
  commands: ToolCommand[];
  srt?: { srtPath: string; content: string };
  ass?: { assPath: string; content: string };
  finalOutput: string;
};

function seconds(n: number): string {
  return n.toFixed(3).replace(/\.?0+$/, '') || '0';
}

export function editPlanToCommands(plan: EditPlan, opts: PlanInputs): PlanCommands {
  const sourceId = plan.sourceFiles[0];
  const input = opts.inputs[sourceId];
  if (!input) throw new Error(`no input path for source file id: ${sourceId}`);
  for (const clip of plan.timeline.clips) {
    if (clip.sourceFile !== sourceId) {
      throw new Error(`Phase A supports one source file per plan; clip references ${clip.sourceFile}`);
    }
  }

  const out = (stage: string) => path.join(opts.outputDir, `${opts.jobId}_${stage}.mp4`);
  const commands: ToolCommand[] = [];
  let current = input;

  // 1. cut: hard cuts become one --segments pass. Any clip with a transition
  // (fade/dissolve/burn) is trimmed alone and the pieces are joined with xfade;
  // 'burn' maps to fadewhite, the closest built-in to the reference's light-leak.
  if (plan.timeline.clips.length > 0) {
    const clips = [...plan.timeline.clips].sort((a, b) => a.in - b.in);
    const wantsTransition = clips.some((c) => c.transition !== 'cut');
    const wantsBridge = clips.some((c) => c.audioLeadMs > 0 || c.audioTrailMs > 0);
    if (wantsBridge) {
      // E3/#6 sound bridge: J/L-cut offsets need per-clip audio trims, which
      // the segment cut tool can't express - one filter_complex does it all.
      const target = out('cut');
      const { filterComplex } = buildSoundBridgeCutFilter(clips);
      commands.push(
        toolCommand('ffmpeg', [
          '-i', current,
          '-filter_complex', filterComplex,
          '-map', '[v]', '-map', '[a]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18',
          '-c:a', 'aac',
          '-y', target,
        ])
      );
      current = target;
    } else if (!wantsTransition) {
      const segments = clips.map((c) => `${seconds(c.in)}-${seconds(c.out)}`).join(',');
      const target = out('cut');
      commands.push(toolCommand('cut', [current, '-o', target, '--segments', segments, '--accurate']));
      current = target;
    } else {
      const pieces: string[] = [];
      clips.forEach((c, i) => {
        const target = out(`seg${i}`);
        commands.push(
          toolCommand('cut', [current, '-o', target, '--segments', `${seconds(c.in)}-${seconds(c.out)}`, '--accurate'])
        );
        pieces.push(target);
      });
      const xfade = (t: string) => (t === 'burn' ? 'fadewhite' : t);
      const types = [...new Set(clips.map((c) => c.transition).filter((t) => t !== 'cut'))];
      if (pieces.length === 1) {
        current = pieces[0];
      } else if (types.length <= 1) {
        const target = out('cut');
        const type = types.length === 0 ? 'none' : xfade(types[0]);
        commands.push(toolCommand('join', [...pieces, '-o', target, '--transition', type, '--duration', '0.25', '--fit', 'crop']));
        current = target;
      } else {
        // Mixed transition types: join pairwise, each with its own type.
        let acc = pieces[0];
        for (let i = 1; i < pieces.length; i++) {
          const target = i === pieces.length - 1 ? out('cut') : out(`join${i}`);
          const type = xfade(clips[i].transition === 'cut' ? 'none' : clips[i].transition);
          commands.push(toolCommand('join', [acc, pieces[i], '-o', target, '--transition', type, '--duration', '0.25', '--fit', 'crop']));
          acc = target;
        }
        current = acc;
      }
    }
  }

  // 2. fit: reframe to the plan's aspect, anchored on the first focus point.
  {
    const target = out('fit');
    const args = [current, '-o', target, '--aspect', plan.reframe.aspect, '--fit', 'crop'];
    const focus = plan.reframe.focus[0];
    if (focus) args.push('--crop-x', String(focus.x), '--crop-y', String(focus.y));
    commands.push(toolCommand('fit', args));
    current = target;
  }

  // 2b. zoom: animated crop around the focus point, scaled back to full size.
  if (plan.zooms.length > 0) {
    const target = out('zoom');
    const size = opts.outputSize ?? { w: 720, h: 1280 };
    const vf = `${buildZoomFilter(plan.zooms, plan.reframe.focus[0])},scale=${size.w}:${size.h}:flags=lanczos`;
    commands.push(toolCommand('ffmpeg', ['-i', current, '-vf', vf, '-c:a', 'copy', '-y', target]));
    current = target;
  }

  // 3. caption: styled words (per-keyword font/colour) take the ASS path, where
  // the engine writes the styles and the measured entrance animation itself;
  // plain words keep the SRT path with the tool's pop animation.
  let srt: PlanCommands['srt'];
  let ass: PlanCommands['ass'];
  if (plan.captions.words.length > 0) {
    const target = out('caption');
    if (hasStyledWords(plan.captions.words)) {
      const assPath = path.join(opts.outputDir, `${opts.jobId}_captions.ass`);
      const style: AssOptions = {
        baseFont: opts.captionStyle?.baseFont ?? 'Montserrat',
        size: opts.captionStyle?.size ?? 64,
        primaryColor: opts.captionStyle?.primaryColor ?? '#FFFFFF',
        outlineColor: opts.captionStyle?.outlineColor,
        marginV: opts.captionStyle?.marginV,
        playResX: opts.captionStyle?.playResX,
        playResY: opts.captionStyle?.playResY,
        entrance: opts.captionStyle?.entrance,
        layout: opts.captionStyle?.layout,
        keywordScale: opts.captionStyle?.keywordScale,
        grouping: opts.captionStyle?.grouping,
        highlight: opts.captionStyle?.highlight,
        secondaryColor: opts.captionStyle?.secondaryColor,
        spacePx: opts.captionStyle?.spacePx,
      };
      ass = { assPath, content: buildAss(plan.captions.words, style) };
      commands.push(toolCommand('caption', [current, '-o', target, '--ass', assPath]));
    } else {
      const srtPath = path.join(opts.outputDir, `${opts.jobId}_captions.srt`);
      srt = { srtPath, content: wordsToSrt(plan.captions.words) };
      const args = [current, '-o', target, '--srt', srtPath];
      if (plan.captions.styleId === 'karaoke') {
        args.push('--animate', 'pop', '--karaoke', '--karaoke-style', 'word');
      } else if (plan.captions.styleId === 'bold') {
        args.push('--animate', 'pop');
      }
      commands.push(toolCommand('caption', args));
    }
    current = target;
  }

  // 3b. sfx: synthesized descending whoosh accents on selected word starts,
  // mixed under the voice before loudness normalisation.
  if (plan.audio.sfx.tick.enabled && plan.captions.words.length > 0) {
    const ticks = selectTicks(plan.captions.words, plan.audio.sfx.tick);
    if (ticks.length > 0) {
      const lastWord = plan.captions.words[plan.captions.words.length - 1];
      const duration = Math.max(lastWord.end, ...plan.timeline.clips.map((c) => c.out - c.in), 0.5) + 1;
      const target = out('sfx');
      const fc = buildTickMixFilter(ticks, plan.audio.sfx.tick.volumeDb, duration);
      commands.push(
        toolCommand('ffmpeg', ['-i', current, '-filter_complex', fc, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-y', target])
      );
      current = target;
    }
  }

  // 3c. music duck (#7, off unless plan.audio.duck): mix the music bed under
  // the voice, ducked to duckFloorDb during speech (measured segments from
  // the word timings, not a sidechain). With no words the floor applies
  // constantly - the plan asked for a bed, there is no speech to follow.
  if (plan.audio.duck && plan.audio.musicTrackId) {
    const musicPath = opts.inputs[plan.audio.musicTrackId];
    if (!musicPath) throw new Error(`no input path for music track id: ${plan.audio.musicTrackId}`);
    const floorDb = plan.audio.duckFloorDb;
    const segments = duckSegments(plan.captions.words);
    const volume =
      segments.length > 0
        ? `'${buildDuckVolumeExpression(segments, floorDb)}':eval=frame`
        : Math.pow(10, floorDb / 20).toFixed(4);
    const target = out('duck');
    const fc = `[1:a]volume=${volume}[musicduck];[0:a][musicduck]amix=inputs=2:duration=first:normalize=0[aout]`;
    commands.push(
      toolCommand('ffmpeg', ['-i', current, '-i', musicPath, '-filter_complex', fc, '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-y', target])
    );
    current = target;
  }

  // 4. loudness: always finish at the plan's LUFS target.
  {
    const target = out('final');
    commands.push(toolCommand('loudness', [current, '-o', target, '--lufs', String(plan.audio.normaliseLufs)]));
    current = target;
  }

  return { commands, srt, ass, finalOutput: current };
}
