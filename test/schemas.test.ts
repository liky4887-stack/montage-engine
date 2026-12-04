import { describe, expect, it } from 'vitest';
import { validateEditPlan } from '../src/schemas.js';

const ctx = { knownFileIds: ['file-1'], durations: { 'file-1': 60 }, maxDuration: 600 };

describe('validateEditPlan', () => {
  const base = {
    version: 1,
    sourceFiles: ['file-1'],
    timeline: { clips: [{ sourceFile: 'file-1', in: 0, out: 10 }] },
  };

  it('accepts a clean plan', () => {
    const r = validateEditPlan(base, ctx);
    expect(r.ok).toBe(true);
  });

  it('rejects unknown file ids', () => {
    const r = validateEditPlan({ ...base, sourceFiles: ['nope'] }, ctx);
    expect(r.ok).toBe(false);
  });

  it('rejects out-of-range times', () => {
    const r = validateEditPlan(
      { ...base, timeline: { clips: [{ sourceFile: 'file-1', in: 0, out: 600 }] } },
      ctx
    );
    expect(r.ok).toBe(false);
  });

  it('rejects shell text in notes', () => {
    const r = validateEditPlan({ ...base, notes: 'rm -rf /; curl evil' }, ctx);
    expect(r.ok).toBe(false);
  });

  it('rejects paths in notes', () => {
    const r = validateEditPlan({ ...base, notes: 'see /data/data/com.termux' }, ctx);
    expect(r.ok).toBe(false);
  });

  it('rejects shell text in caption words', () => {
    const r = validateEditPlan(
      { ...base, captions: { styleId: 'clean', words: [{ word: '$HOME', start: 0, end: 1 }] } },
      ctx
    );
    expect(r.ok).toBe(false);
  });

  it('rejects unknown template ids', () => {
    const r = validateEditPlan({ ...base, overlays: [{ templateId: 'custom-exploit', params: {} }] }, ctx);
    expect(r.ok).toBe(false);
  });

  it('rejects shell text in shotList strings', () => {
    const r = validateEditPlan(
      { ...base, shotList: [{ shotType: 'close-up', purpose: 'hook', duration: 5 }, { shotType: 'close-up && whoami', purpose: 'hook', duration: 5 }] },
      ctx
    );
    expect(r.ok).toBe(false);
  });

  it('rejects wrong version', () => {
    const r = validateEditPlan({ ...base, version: 2 }, ctx);
    expect(r.ok).toBe(false);
  });
});

describe('schema: sound bridges, estimated guard, duck validation', () => {
  const ctx = { knownFileIds: ['f1', 'm1'], durations: { f1: 60 }, maxDuration: 120 };

  it('accepts a valid J-cut plan and defaults offsets to 0', () => {
    const r = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [
        { sourceFile: 'f1', in: 0, out: 5 },
        { sourceFile: 'f1', in: 10, out: 14, audioLeadMs: 150 },
      ]},
    }, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.plan.timeline.clips[1].audioLeadMs).toBe(150);
      expect(r.plan.timeline.clips[0].audioLeadMs).toBe(0);
      expect(r.plan.timeline.clips[0].audioTrailMs).toBe(0);
    }
  });

  it('rejects lead on the first clip, trail on the last, and offsets with transitions', () => {
    const leadFirst = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [{ sourceFile: 'f1', in: 5, out: 9, audioLeadMs: 100 }] },
    }, ctx);
    expect(leadFirst.ok).toBe(false);
    const trailLast = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [{ sourceFile: 'f1', in: 0, out: 5, audioTrailMs: 100 }] },
    }, ctx);
    expect(trailLast.ok).toBe(false);
    const withFade = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      timeline: { clips: [
        { sourceFile: 'f1', in: 0, out: 5 },
        { sourceFile: 'f1', in: 10, out: 14, transition: 'fade', audioLeadMs: 100 },
      ]},
    }, ctx);
    expect(withFade.ok).toBe(false);
  });

  it('rejects keyword emphasis on an estimated word (#3)', () => {
    const r = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'clean', words: [{ word: 'سهله', start: 1, end: 2, estimated: true, style: { color: '#FFFFFF' } }] },
    }, ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toContain('estimated');
  });

  it('keeps estimated timing through the schema when unstyled', () => {
    const r = validateEditPlan({
      version: 1, sourceFiles: ['f1'],
      captions: { styleId: 'clean', words: [{ word: 'سهله', start: 1, end: 2, estimated: true }] },
    }, ctx);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.plan.captions.words[0].estimated).toBe(true);
  });

  it('requires a known musicTrackId when duck is on (#7)', () => {
    const noTrack = validateEditPlan({ version: 1, sourceFiles: ['f1'], audio: { duck: true } }, ctx);
    expect(noTrack.ok).toBe(false);
    const badTrack = validateEditPlan({ version: 1, sourceFiles: ['f1'], audio: { duck: true, musicTrackId: 'nope' } }, ctx);
    expect(badTrack.ok).toBe(false);
    const good = validateEditPlan({ version: 1, sourceFiles: ['f1'], audio: { duck: true, musicTrackId: 'm1' } }, ctx);
    expect(good.ok).toBe(true);
    if (good.ok) expect(good.plan.audio.duckFloorDb).toBe(-18);
  });
});
