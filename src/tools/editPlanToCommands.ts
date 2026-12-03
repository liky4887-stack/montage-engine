import path from 'node:path';
import type { EditPlan } from '../schemas.js';
import { ToolCommand, toolCommand } from './registry.js';
import { wordsToSrt } from './srt.js';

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
};

export type PlanCommands = {
  commands: ToolCommand[];
  srt?: { srtPath: string; content: string };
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

  // 1. cut: timeline clips become one --segments pass, in order.
  if (plan.timeline.clips.length > 0) {
    const clips = [...plan.timeline.clips].sort((a, b) => a.in - b.in);
    const segments = clips.map((c) => `${seconds(c.in)}-${seconds(c.out)}`).join(',');
    const target = out('cut');
    commands.push(toolCommand('cut', [current, '-o', target, '--segments', segments, '--accurate']));
    current = target;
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

  // 3. caption: plan words become an SRT, burned in with the plan's style.
  let srt: PlanCommands['srt'];
  if (plan.captions.words.length > 0) {
    const srtPath = path.join(opts.outputDir, `${opts.jobId}_captions.srt`);
    srt = { srtPath, content: wordsToSrt(plan.captions.words) };
    const target = out('caption');
    const args = [current, '-o', target, '--srt', srtPath];
    if (plan.captions.styleId === 'karaoke') {
      args.push('--animate', 'pop', '--karaoke', '--karaoke-style', 'word');
    } else if (plan.captions.styleId === 'bold') {
      args.push('--animate', 'pop');
    }
    commands.push(toolCommand('caption', args));
    current = target;
  }

  // 4. loudness: always finish at the plan's LUFS target.
  {
    const target = out('final');
    commands.push(toolCommand('loudness', [current, '-o', target, '--lufs', String(plan.audio.normaliseLufs)]));
    current = target;
  }

  return { commands, srt, finalOutput: current };
}
