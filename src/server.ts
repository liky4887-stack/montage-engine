import fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import cors from '@fastify/cors';
import fs from 'fs';
import path from 'path';
import { config, ensureMediaDir } from './config.js';
import { allowPairingAttempt, pair, verifyAccessToken } from './auth.js';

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

  app.get('/capabilities', { preHandler: requirePair }, async () => ({ ok: true, capabilities: [] }));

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
