import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerGuard } from './auth/guard.js';
import { registerAuthRoutes } from './auth/routes.js';
import { registerChequeRoutes } from './cheques/routes.js';
import type { Config } from './config.js';
import { openDb } from './db.js';
import { HttpError, fail } from './http.js';
import { registerImportRoutes } from './imports/routes.js';
import { registerLayoutRoutes } from './layouts/routes.js';
import { registerPartyRoutes } from './parties/routes.js';
import { registerReportRoutes } from './reports/routes.js';
import { registerSettingsRoutes } from './settings/routes.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DatabaseSync;
    /** Current time in milliseconds. Replaceable so tests can move the clock. */
    now: () => number;
    config: Config;
    /** Each check throws an HttpError when a layout must not be deleted. Later modules add theirs. */
    layoutDeleteChecks: ((layoutId: number, accountId: number) => void)[];
  }
}

export async function buildApp(opts: { config: Config; now?: () => number }): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 1024 * 1024 });
  const db = openDb(opts.config.dataDir);
  app.decorate('db', db);
  app.decorate('now', opts.now ?? Date.now);
  app.decorate('config', opts.config);
  app.decorate('layoutDeleteChecks', []);
  app.addHook('onClose', async () => db.close());

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, _request, reply) => {
    if (err instanceof HttpError) {
      return fail(reply.headers(err.headers), err.status, err.code, err.message);
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      const code = err.statusCode === 413 ? 'too_large' : 'invalid';
      const message = err.statusCode === 413 ? 'That file is too large' : err.message;
      return fail(reply, err.statusCode, code, message);
    }
    app.log.error(err);
    return fail(reply, 500, 'server_error', 'Something went wrong on the server');
  });

  // The page may load scripts, styles and pictures only from this server, and may not be shown inside another site.
  const contentPolicy = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
    "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
  ].join('; ');
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    reply.header('content-security-policy', contentPolicy);
    if (request.url.startsWith('/api/') && !reply.hasHeader('cache-control')) {
      reply.header('cache-control', 'private, no-store');
    }
    // Over HTTPS the browser is told to keep using HTTPS for this address.
    if (opts.config.https) reply.header('strict-transport-security', 'max-age=31536000');
  });

  const webDir = opts.config.webDir ? resolve(opts.config.webDir) : null;
  const hasWeb = webDir !== null && existsSync(join(webDir, 'index.html'));
  if (hasWeb) await app.register(fastifyStatic, { root: webDir, wildcard: true });

  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0];
    // Screen addresses such as /register are handled by the web app itself, so they all get its page.
    if (hasWeb && request.method === 'GET' && !path.startsWith('/api/') && extname(path) === '') {
      return reply.sendFile('index.html');
    }
    return fail(reply, 404, 'not_found', 'Not found');
  });

  await app.register(cookie);
  await app.register(multipart);
  registerGuard(app);
  registerAuthRoutes(app);
  registerSettingsRoutes(app);
  registerLayoutRoutes(app);
  registerPartyRoutes(app);
  registerChequeRoutes(app);
  registerImportRoutes(app);
  registerReportRoutes(app);

  return app;
}
