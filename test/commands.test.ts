import { describe, expect, it } from 'vitest';
import { editPlanToCommands } from '../src/tools/editPlanToCommands.js';
import { editPlanSchema } from '../src/schemas.js';

const opts = { inputs: { f1: '/media/f1.mp4' }, outputDir: '/media/jobs', jobId: 'j1' };

describe('editPlanToCommands stage wiring', () => {
  it('keeps the single cut pass for hard cuts', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [{ sourceFile: 'f1', in: 0, out: 5 }, { sourceFile: 'f1', in: 6, out: 10 }] },
    });
    const r = editPlanToCommands(plan, opts);
    expect(r.commands[0].tool).toBe('cut');
    expect(r.commands[0].args.join(' ')).toContain('--segments 0-5,6-10');
    expect(r.commands.some((c) => c.tool === 'join')).toBe(false);
  });

  it('routes transitions through trim + join with xfade', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [
        { sourceFile: 'f1', in: 0, out: 5 },
        { sourceFile: 'f1', in: 6, out: 10, transition: 'dissolve' },
      ]},
    });
    const r = editPlanToCommands(plan, opts);
    const cuts = r.commands.filter((c) => c.tool === 'cut');
    const joins = r.commands.filter((c) => c.tool === 'join');
    expect(cuts).toHaveLength(2);
    expect(joins).toHaveLength(1);
    expect(joins[0].args.join(' ')).toContain('--transition dissolve');
  });

  it('maps burn to fadewhite (closest built-in to the light-leak)', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [
        { sourceFile: 'f1', in: 0, out: 5 },
        { sourceFile: 'f1', in: 6, out: 10, transition: 'burn' },
      ]},
    });
    const r = editPlanToCommands(plan, opts);
    const join = r.commands.find((c) => c.tool === 'join');
    expect(join?.args.join(' ')).toContain('--transition fadewhite');
  });

  it('styled words switch captions to the ASS path', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'clean', words: [
        { word: 'plain', start: 0, end: 0.4 },
        { word: 'key', start: 0.4, end: 0.9, style: { font: 'Playfair Display', color: '#FF0000', italic: true } },
      ]},
    });
    const r = editPlanToCommands(plan, opts);
    expect(r.ass).toBeDefined();
    expect(r.srt).toBeUndefined();
    expect(r.ass!.content).toContain('Playfair Display');
    const cap = r.commands.find((c) => c.tool === 'caption');
    expect(cap?.args.join(' ')).toContain('--ass');
  });

  it('plain words keep the SRT path', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'bold', words: [{ word: 'hi', start: 0, end: 0.4 }] },
    });
    const r = editPlanToCommands(plan, opts);
    expect(r.srt).toBeDefined();
    expect(r.ass).toBeUndefined();
    const cap = r.commands.find((c) => c.tool === 'caption');
    expect(cap?.args.join(' ')).toContain('--animate pop');
  });

  it('adds a zoom ffmpeg stage after fit when zooms exist', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      zooms: [{ start: 0, end: 1.5, to: 1.2, easing: 'easeOut' }],
    });
    const r = editPlanToCommands(plan, opts);
    const zoom = r.commands.find((c) => c.tool === 'ffmpeg' && c.args.includes('-vf'));
    expect(zoom).toBeDefined();
    expect(zoom!.args[zoom!.args.indexOf('-vf') + 1]).toContain('crop=w=');
    expect(zoom!.args[zoom!.args.indexOf('-vf') + 1]).toContain('scale=720:1280');
  });

  it('adds a tick SFX mix stage before loudness when enabled', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'clean', words: [
        { word: 'one', start: 0, end: 0.3 }, { word: 'two', start: 0.4, end: 0.7 },
      ]},
      audio: { sfx: { tick: { enabled: true, density: 1, seed: 3 } } },
    });
    const r = editPlanToCommands(plan, opts);
    const sfx = r.commands.find((c) => c.tool === 'ffmpeg' && c.args.includes('-filter_complex'));
    expect(sfx).toBeDefined();
    expect(sfx!.args.join(' ')).toContain('aevalsrc');
    expect(sfx!.args.join(' ')).toContain('[aout]');
    // stage order: sfx before loudness
    const idxSfx = r.commands.indexOf(sfx!);
    const idxLoud = r.commands.findIndex((c) => c.tool === 'loudness');
    expect(idxSfx).toBeLessThan(idxLoud);
  });

  it('no sfx stage when disabled', () => {
    const plan = editPlanSchema.parse({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'clean', words: [{ word: 'hi', start: 0, end: 0.4 }] },
    });
    const r = editPlanToCommands(plan, opts);
    expect(r.commands.some((c) => c.tool === 'ffmpeg')).toBe(false);
  });
});
