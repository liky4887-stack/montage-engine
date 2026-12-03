import fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import cors from '@fastify/cors';
import fs from 'fs';
import path from 'path';
import { config, ensureMediaDir } from './config.js';
import { allowPairingAttempt, pair, verifyAccessToken } from './auth.js';
import { probeCapabilities, CapabilityReport } from './capabilities.js';
import { validateEditPlan, PlanContext } from './schemas.js';
import { editPlanToCommands } from './tools/editPlanToCommands.js';

function bearerToken(req: FastifyRequest): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length).trim();
}

async function requirePair(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!verifyAccessToken(bearerToken(req))) {
    await reply.status(401).send({ error: 'pair first: type the code from Termux into the app' });
  }
}

export async function buildApp(): Promise<FastifyInstance> {
  const app = fastify({ logger: true, bodyLimit: config.maxUploadBytes });
  await app.register(multipart, { limits: { fileSize: config.maxUploadBytes } });
  // Loopback only: the engine binds 127.0.0.1, so only this phone can reach it.
  await app.register(cors, { origin: '*' });

  ensureMediaDir();

  app.get('/health', async () => ({ ok: true }));

  // Pairing: one-time 6-digit code printed in Termux, rate limited.
  // There is no bypass: a wrong or missing code never yields tokens.
  app.post('/pair', async (req, reply) => {
    if (!allowPairingAttempt()) {
      return reply.status(429).send({ error: 'too many pairing attempts, wait a minute' });
    }
    const body = (req.body ?? {}) as { code?: unknown };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) return reply.status(400).send({ error: 'code is required' });
    const tokens = pair(code);
    if (!tokens) return reply.status(401).send({ error: 'wrong code' });
    return reply.send(tokens);
  });

  // Real capability probe, cached 30s so the app can poll cheaply.
  let capCache: { at: number; report: CapabilityReport } | null = null;
  app.get('/capabilities', { preHandler: requirePair }, async () => {
    if (!capCache || Date.now() - capCache.at > 30_000) {
      capCache = { at: Date.now(), report: await probeCapabilities() };
    }
    return { ok: true, ...capCache.report };
  });

  // Validate a raw EditPlan against device context. Never executes anything.
  app.post('/plans/validate', { preHandler: requirePair }, async (req, reply) => {
    const body = (req.body ?? {}) as { plan?: unknown; ctx?: unknown };
    const ctx = body.ctx as PlanContext | undefined;
    if (!ctx || !Array.isArray(ctx.knownFileIds) || typeof ctx.durations !== 'object' || typeof ctx.maxDuration !== 'number') {
      return reply.status(400).send({ error: 'ctx with knownFileIds, durations and maxDuration is required' });
    }
    const result = validateEditPlan(body.plan, ctx);
    if (!result.ok) return reply.status(422).send({ ok: false, errors: result.errors });
    return reply.send({ ok: true, plan: result.plan });
  });

  // Dry-run preview: the validated plan's ffmpeg command list. Nothing runs.
  app.post('/plans/preview', { preHandler: requirePair }, async (req, reply) => {
    const body = (req.body ?? {}) as {
      plan?: unknown;
      ctx?: unknown;
      inputs?: unknown;
      outputDir?: unknown;
      jobId?: unknown;
    };
    const ctx = body.ctx as PlanContext | undefined;
    if (!ctx || !Array.isArray(ctx.knownFileIds) || typeof ctx.durations !== 'object' || typeof ctx.maxDuration !== 'number') {
      return reply.status(400).send({ error: 'ctx with knownFileIds, durations and maxDuration is required' });
    }
    const jobId = typeof body.jobId === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(body.jobId) ? body.jobId : null;
    if (!jobId) return reply.status(400).send({ error: 'jobId must be 1-64 chars of letters, digits or dash' });
    if (typeof body.outputDir !== 'string' || !body.outputDir.startsWith(config.mediaDir)) {
      return reply.status(400).send({ error: 'outputDir must be inside the media dir' });
    }
    const inputs = (body.inputs ?? {}) as Record<string, string>;
    for (const p of Object.values(inputs)) {
      if (typeof p !== 'string' || !p.startsWith(config.mediaDir)) {
        return reply.status(400).send({ error: 'all input paths must be inside the media dir' });
      }
    }
    const result = validateEditPlan(body.plan, ctx);
    if (!result.ok) return reply.status(422).send({ ok: false, errors: result.errors });
    try {
      const preview = editPlanToCommands(result.plan, { inputs, outputDir: body.outputDir, jobId });
      return reply.send({ ok: true, dryRun: true, commands: preview.commands, finalOutput: preview.finalOutput, srt: preview.srt ?? null, ass: preview.ass ?? null });
    } catch (err) {
      return reply.status(422).send({ ok: false, errors: [(err as Error).message] });
    }
  });

  app.post('/uploads', { preHandler: requirePair }, async (req, reply) => {
    try {
      const data = await req.file();
      if (!data) return reply.status(400).send({ error: 'No file uploaded' });

      const buffer = await data.toBuffer();
      const fileId = 'file-' + Date.now();

      const uploadDir = path.join(config.mediaDir, 'uploads');
      fs.mkdirSync(uploadDir, { recursive: true });

      const filePath = path.join(uploadDir, fileId + '.mp4');
      fs.writeFileSync(filePath, buffer);

      req.log.info({ fileId, size: buffer.length }, 'File uploaded successfully');
      return reply.send({ id: fileId, file_id: fileId, status: 'uploaded' });
    } catch (err: any) {
      req.log.error(err);
      return reply.status(500).send({ error: err.message });
    }
  });

  return app;
}
