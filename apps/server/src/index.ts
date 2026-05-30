import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import { sql } from 'drizzle-orm';
import { WebSocketServer } from 'ws';
import { setPersistence, setupWSConnection } from 'y-websocket/bin/utils';
import { config } from './config.js';
import { db, pool } from './db/client.js';
import { bindState, writeState } from './persistence/y-postgres.js';
import { registerGoogleOAuth } from './auth/google.js';
import { registerAuthRoutes } from './auth/routes.js';
import { verifySession } from './auth/jwt.js';
import { getDocAccess } from './auth/access.js';
import { registerDocumentRoutes } from './api/documents.js';

function rejectUpgrade(socket: Duplex, code: number, msg: string): void {
  socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

async function handleUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  fastify: FastifyInstance,
  wss: WebSocketServer,
): Promise<void> {
  try {
    const cookies = fastify.parseCookie(req.headers.cookie ?? '');
    const token = cookies[config.sessionCookieName];
    const payload = token ? verifySession(token) : null;
    if (!payload) return rejectUpgrade(socket, 401, 'Unauthorized');

    const docName = (req.url ?? '').slice(1).split('?')[0];
    if (!docName) return rejectUpgrade(socket, 400, 'Bad Request');

    const role = await getDocAccess(payload.sub, docName);
    if (!role) return rejectUpgrade(socket, 404, 'Not Found');

    wss.handleUpgrade(req, socket, head, (ws) => {
      setupWSConnection(ws, req);
    });
  } catch (err) {
    console.error('[ws-upgrade] error:', err);
    rejectUpgrade(socket, 500, 'Internal Server Error');
  }
}

async function main(): Promise<void> {
  await db.execute(sql`select 1`);
  console.log('[notify-server] db connected');

  const fastify = Fastify({ logger: false });

  if (config.corsOrigins) {
    await fastify.register(cors, {
      origin: config.corsOrigins,
      credentials: true,
    });
  }
  await fastify.register(cookie);
  await registerGoogleOAuth(fastify);
  await registerAuthRoutes(fastify);
  await registerDocumentRoutes(fastify);

  fastify.get('/health', async () => ({ ok: true }));

  setPersistence({ bindState, writeState });
  const wss = new WebSocketServer({ noServer: true });

  fastify.server.on('upgrade', (req, socket, head) => {
    void handleUpgrade(req, socket, head, fastify, wss);
  });

  await fastify.listen({ port: config.port, host: config.host });
  console.log(`[notify-server] http://${config.host}:${config.port}`);
  console.log(`[notify-server] ws://${config.host}:${config.port}/<doc-id>`);

  const shutdown = async (signal: string) => {
    console.log(`[notify-server] ${signal} received, shutting down`);
    await fastify.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[notify-server] fatal:', err);
  process.exit(1);
});
