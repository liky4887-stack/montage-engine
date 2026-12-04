import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { TOOLS, TOOL_SCRIPTS_DIR, ToolName, toolCommand, vendoredToolsPresent } from '../src/tools/registry.js';
import { groupWordsIntoCues, groupWordsIntoCuesPhrased, wordsToSrt } from '../src/tools/srt.js';
import { editPlanToCommands } from '../src/tools/editPlanToCommands.js';
import { editPlanSchema } from '../src/schemas.js';
import path from 'node:path';

describe('vendored tool registry', () => {
  it('has a script on disk for every registered tool', () => {
    const { ok, missing } = vendoredToolsPresent();
    expect(missing).toEqual([]);
    expect(ok).toBe(true);
    for (const name of Object.keys(TOOLS) as ToolName[]) {
      if (name === 'ffmpeg') continue; // system binary, not a vendored script
      expect(fs.existsSync(path.join(TOOL_SCRIPTS_DIR, TOOLS[name].script))).toBe(true);
    }
  });

  it('ships the vendored MIT licence next to the tools', () => {
    expect(fs.existsSync(path.join(TOOL_SCRIPTS_DIR, '..', 'LICENSE'))).toBe(true);
  });
});

describe('wordsToSrt', () => {
  it('groups words into cues and formats timestamps', () => {
    const words = [
      { word: 'hello', start: 0, end: 0.4 },
      { word: 'there', start: 0.4, end: 0.8 },
      { word: 'world', start: 0.8, end: 1.2 },
    ];
    const srt = wordsToSrt(words);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:01,200\nhello there world');
  });

  it('phrased grouping breaks at pauses and punctuation, not mid-phrase', () => {
    // "lan tudhnib fi" / "al-khalawat" must stay one cue: only 0.1s gaps.
    const words = [
      { word: 'lan', start: 0, end: 0.3 },
      { word: 'tudhnib', start: 0.3, end: 0.8 },
      { word: 'fi', start: 0.8, end: 1.0 },
      { word: 'al-khalawat', start: 1.0, end: 1.6 },
      // 0.8s pause -> new cue even though the cap is not reached
      { word: 'lakinnaha', start: 2.4, end: 3.0 },
      // sentence punctuation -> new cue
      { word: 'takunu.', start: 3.0, end: 3.5 },
      { word: 'thumma', start: 3.5, end: 3.9 },
    ];
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues.map((c) => c.map((w) => w.word).join(' '))).toEqual([
      'lan tudhnib fi al-khalawat',
      'lakinnaha takunu.',
      'thumma',
    ]);
  });

  it('phrased grouping merges lone single-word cues into a fitting neighbour', () => {
    // duration cap forces a hard break that leaves "wallah" alone; the merge
    // pass reattaches it because the combined cue fits the slack allowance.
    const words = [
      { word: 'khudh', start: 0, end: 0.4 },
      { word: 'minni', start: 0.4, end: 0.8 },
      { word: 'lilkhayr', start: 0.8, end: 1.2 },
      { word: 'wallah', start: 1.2, end: 1.6 },
      { word: 'wallah', start: 1.6, end: 3.0 }, // stretched: hard break, then merge back
    ];
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues.length).toBe(1);
    expect(cues[0].length).toBe(5);
  });

  it('phrased grouping leaves an unmergeable lone word alone', () => {
    // previous cue is at the cap and the merge would blow the duration slack:
    // the lone word keeps its own page.
    const words = Array.from({ length: 4 }, (_, i) => ({
      word: `w${i}`,
      start: i * 0.3,
      end: i * 0.3 + 0.3,
    }));
    words.push({ word: 'qabl', start: 1.2, end: 5.0 }); // 5.0-0 = 5s > 2.5*1.6 slack
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues.length).toBe(2);
    expect(cues[1].map((w) => w.word)).toEqual(['qabl']);
  });

  it('phrased grouping keeps the hard word cap (pagination v2: 4 words)', () => {
    const words = Array.from({ length: 7 }, (_, i) => ({
      word: `w${i}`,
      start: i * 0.3,
      end: i * 0.3 + 0.3,
    }));
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues[0].length).toBe(4);
    expect(cues[1].length).toBe(3);
  });

  it('pagination v2 breaks at the 34-character page limit', () => {
    // 4 words of 8 chars = 35 chars with spaces: over the 34 cap, so the
    // page breaks after the third word even though the word cap allows 4.
    const words = Array.from({ length: 5 }, (_, i) => ({
      word: 'aaaaaaaa',
      start: i * 0.3,
      end: i * 0.3 + 0.3,
    }));
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues[0].length).toBe(3);
    expect(cues[1].length).toBe(2);
  });

  it('pagination v2 breaks at speech gaps over 450ms but not under', () => {
    const words = [
      { word: 'one', start: 0, end: 0.3 },
      { word: 'two', start: 0.74, end: 1.0 }, // 0.44s gap: same page
      { word: 'three', start: 1.47, end: 1.8 }, // 0.47s gap: new page
    ];
    const cues = groupWordsIntoCuesPhrased(words);
    expect(cues.length).toBe(2);
    expect(cues[0].map((w) => w.word)).toEqual(['one', 'two']);
    expect(cues[1].map((w) => w.word)).toEqual(['three']);
  });

  it('splits cues at the word cap', () => {
    const words = Array.from({ length: 7 }, (_, i) => ({
      word: `w${i}`,
      start: i * 0.3,
      end: i * 0.3 + 0.3,
    }));
    const cues = groupWordsIntoCues(words);
    expect(cues.length).toBe(2);
    expect(cues[0].length).toBe(5);
    expect(cues[1].length).toBe(2);
  });
});

const basePlan = editPlanSchema.parse({
  version: 1,
  sourceFiles: ['file-1'],
  timeline: { clips: [{ sourceFile: 'file-1', in: 2, out: 12 }] },
  captions: {
    styleId: 'karaoke',
    words: [
      { word: 'hi', start: 0, end: 0.5 },
      { word: 'you', start: 0.5, end: 1 },
    ],
  },
  reframe: { aspect: '9:16', focus: [{ start: 0, end: 5, x: 0.25, y: 0.5 }] },
  audio: { normaliseLufs: -14, duck: false, musicTrackId: null },
});

const opts = { inputs: { 'file-1': '/media/uploads/file-1.mp4' }, outputDir: '/media/jobs', jobId: 'job1' };

describe('editPlanToCommands', () => {
  it('maps a plan to cut, fit, caption, loudness in order', () => {
    const { commands, srt, finalOutput } = editPlanToCommands(basePlan, opts);
    expect(commands.map((c) => c.tool)).toEqual(['cut', 'fit', 'caption', 'loudness']);

    const cut = commands[0];
    expect(cut.args).toContain('--segments');
    expect(cut.args[cut.args.indexOf('--segments') + 1]).toBe('2-12');
    expect(cut.args[0]).toBe('/media/uploads/file-1.mp4');

    const fit = commands[1];
    expect(fit.args).toContain('--aspect');
    expect(fit.args[fit.args.indexOf('--aspect') + 1]).toBe('9:16');
    expect(fit.args[fit.args.indexOf('--crop-x') + 1]).toBe('0.25');

    const caption = commands[2];
    expect(caption.args).toEqual(expect.arrayContaining(['--animate', 'pop', '--karaoke', '--karaoke-style', 'word']));
    expect(srt?.content).toContain('hi you');

    const loud = commands[3];
    expect(loud.args[loud.args.indexOf('--lufs') + 1]).toBe('-14');
    expect(finalOutput).toBe('/media/jobs/job1_final.mp4');
  });

  it('skips cut when the timeline is empty', () => {
    const plan = editPlanSchema.parse({ ...basePlan, timeline: { clips: [] } });
    const { commands } = editPlanToCommands(plan, opts);
    expect(commands.map((c) => c.tool)).toEqual(['fit', 'caption', 'loudness']);
    expect(commands[0].args[0]).toBe('/media/uploads/file-1.mp4');
  });

  it('skips caption when there are no words', () => {
    const plan = editPlanSchema.parse({ ...basePlan, captions: { styleId: 'clean', words: [] } });
    const { commands, srt } = editPlanToCommands(plan, opts);
    expect(commands.map((c) => c.tool)).toEqual(['cut', 'fit', 'loudness']);
    expect(srt).toBeUndefined();
  });

  it('clean style adds no animation flags', () => {
    const plan = editPlanSchema.parse({
      ...basePlan,
      captions: { styleId: 'clean', words: [{ word: 'hi', start: 0, end: 0.5 }] },
    });
    const { commands } = editPlanToCommands(plan, opts);
    const caption = commands.find((c) => c.tool === 'caption')!;
    expect(caption.args).not.toContain('--animate');
    expect(caption.args).not.toContain('--karaoke');
  });

  it('chains each tool on the previous output', () => {
    const { commands } = editPlanToCommands(basePlan, opts);
    for (let i = 1; i < commands.length; i++) {
      const prevOut = commands[i - 1].args[commands[i - 1].args.indexOf('-o') + 1];
      expect(commands[i].args[0]).toBe(prevOut);
    }
  });

  it('refuses a plan whose clips span two source files in Phase A', () => {
    const plan = editPlanSchema.parse({
      ...basePlan,
      sourceFiles: ['file-1', 'file-2'],
      timeline: {
        clips: [
          { sourceFile: 'file-1', in: 0, out: 5 },
          { sourceFile: 'file-2', in: 0, out: 5 },
        ],
      },
    });
    expect(() =>
      editPlanToCommands(plan, { ...opts, inputs: { 'file-1': '/a.mp4', 'file-2': '/b.mp4' } })
    ).toThrow(/one source file/);
  });

  it('builds argv with no shell metacharacters introduced by the mapper', () => {
    const { commands } = editPlanToCommands(basePlan, opts);
    for (const c of commands) {
      for (const arg of c.args) {
        expect(arg).not.toMatch(/[;&|`$<>\\]/);
      }
    }
  });
});
