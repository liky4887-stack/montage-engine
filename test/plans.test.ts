import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-media-plans-'));
process.env.MEDIA_DIR = MEDIA;

const { buildApp } = await import('../src/server.js');
const { newPairingCode } = await import('../src/auth.js');

let app: FastifyInstance;
let token: string;

beforeAll(async () => {
  app = await buildApp();
  const code = newPairingCode();
  const paired = await app.inject({ method: 'POST', url: '/pair', payload: { code } });
  token = paired.json().accessToken;
});

afterAll(async () => {
  await app.close();
});

const ctx = { knownFileIds: ['f1'], durations: { f1: 120 }, maxDuration: 600 };
const validPlan = {
  version: 1,
  sourceFiles: ['f1'],
  timeline: { clips: [{ sourceFile: 'f1', in: 1, out: 10 }] },
  captions: { styleId: 'clean', words: [{ word: 'hi', start: 1, end: 1.4 }] },
};

describe('plan routes', () => {
  it('capabilities reports the real probe, not an empty list', async () => {
    const res = await app.inject({ method: 'GET', url: '/capabilities', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    expect(body.ffmpeg).toHaveProperty('available');
    expect(typeof body.ffmpeg.available).toBe('boolean');
    expect(body.features).toHaveProperty('broll');
    expect(body.features).toHaveProperty('objectSeparation');
    expect(body.features).toHaveProperty('hyperframes');
    expect(body.renderer).toBe('ffmpeg');
    // ffmpeg exists in this environment, so the probe should find it
    expect(body.ffmpeg.available).toBe(true);
  });

  it('validate rejects requests without ctx', async () => {
    const res = await app.inject({
      method: 'POST', url: '/plans/validate',
      headers: { authorization: `Bearer ${token}` },
      payload: { plan: validPlan },
    });
    expect(res.statusCode).toBe(400);
  });

  it('validate accepts a good plan and rejects shell text', async () => {
    const ok = await app.inject({
      method: 'POST', url: '/plans/validate',
      headers: { authorization: `Bearer ${token}` },
      payload: { plan: validPlan, ctx },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().ok).toBe(true);

    const evil = { ...validPlan, notes: 'run rm -rf /tmp/x; done' };
    const bad = await app.inject({
      method: 'POST', url: '/plans/validate',
      headers: { authorization: `Bearer ${token}` },
      payload: { plan: evil, ctx },
    });
    expect(bad.statusCode).toBe(422);
    expect(bad.json().ok).toBe(false);
  });

  it('validate rejects unknown source files', async () => {
    const res = await app.inject({
      method: 'POST', url: '/plans/validate',
      headers: { authorization: `Bearer ${token}` },
      payload: { plan: { ...validPlan, sourceFiles: ['nope'] }, ctx },
    });
    expect(res.statusCode).toBe(422);
  });

  it('preview returns the dry-run command list for a valid plan', async () => {
    const res = await app.inject({
      method: 'POST', url: '/plans/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        plan: validPlan,
        ctx,
        jobId: 'job-1',
        outputDir: path.join(MEDIA, 'jobs'),
        inputs: { f1: path.join(MEDIA, 'uploads', 'f1.mp4') },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.dryRun).toBe(true);
    expect(body.commands.length).toBeGreaterThan(0);
    expect(body.commands[0].args.join(' ')).toContain('--segments');
    expect(body.finalOutput).toContain(MEDIA);
  });

  it('preview refuses paths outside the media dir', async () => {
    const res = await app.inject({
      method: 'POST', url: '/plans/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        plan: validPlan,
        ctx,
        jobId: 'job-2',
        outputDir: '/etc',
        inputs: { f1: path.join(MEDIA, 'uploads', 'f1.mp4') },
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('preview refuses bad job ids', async () => {
    const res = await app.inject({
      method: 'POST', url: '/plans/preview',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        plan: validPlan,
        ctx,
        jobId: 'bad;id',
        outputDir: path.join(MEDIA, 'jobs'),
        inputs: { f1: path.join(MEDIA, 'uploads', 'f1.mp4') },
      },
    });
    expect(res.statusCode).toBe(400);
  });

  it('plan routes need pairing', async () => {
    for (const url of ['/plans/validate', '/plans/preview']) {
      const res = await app.inject({ method: 'POST', url, payload: {} });
      expect(res.statusCode).toBe(401);
    }
  });
});
