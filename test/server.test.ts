import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

// Media dir must point at a throwaway location before config is imported.
process.env.MEDIA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-media-'));

const { buildApp } = await import('../src/server.js');
const { newPairingCode } = await import('../src/auth.js');

let app: FastifyInstance;

beforeAll(async () => {
  app = await buildApp();
});

afterAll(async () => {
  await app.close();
});

describe('engine routes', () => {
  it('health is open', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
  });

  it('rejects pairing without a code', async () => {
    const res = await app.inject({ method: 'POST', url: '/pair', payload: {} });
    expect(res.statusCode).toBe(400);
  });

  it('never accepts the old hardcoded bypass and never issues dev tokens', async () => {
    newPairingCode();
    const res = await app.inject({ method: 'POST', url: '/pair', payload: { code: 'wrong1' } });
    expect(res.statusCode).toBe(401);
    expect(res.json().accessToken).toBeUndefined();
  });

  it('pairs with the real one-time code and guards routes with the token', async () => {
    const code = newPairingCode();
    const paired = await app.inject({ method: 'POST', url: '/pair', payload: { code } });
    expect(paired.statusCode).toBe(200);
    const { accessToken, refreshToken } = paired.json();
    expect(accessToken).toBeTruthy();
    expect(refreshToken).toBeTruthy();
    // dev-token-123456 must never appear
    expect(accessToken).not.toContain('dev-token');

    // single use
    const again = await app.inject({ method: 'POST', url: '/pair', payload: { code } });
    expect(again.statusCode).toBe(401);

    // routes need the token
    const noAuth = await app.inject({ method: 'GET', url: '/capabilities' });
    expect(noAuth.statusCode).toBe(401);
    const withAuth = await app.inject({
      method: 'GET',
      url: '/capabilities',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(withAuth.statusCode).toBe(200);

    const uploadNoAuth = await app.inject({ method: 'POST', url: '/uploads' });
    expect(uploadNoAuth.statusCode).toBe(401);
  });

  it('rate limits repeated pairing attempts', async () => {
    newPairingCode();
    let saw429 = false;
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({ method: 'POST', url: '/pair', payload: { code: '000000' } });
      if (res.statusCode === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});

describe('startup config', () => {
  it('binds the loopback interface by default', async () => {
    const { config } = await import('../src/config.js');
    expect(config.host).toBe('127.0.0.1');
  });
});
