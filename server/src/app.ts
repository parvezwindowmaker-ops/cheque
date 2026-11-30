import type { DatabaseSync } from 'node:sqlite';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { registerGuard } from './auth/guard.js';
import { registerAuthRoutes } from './auth/routes.js';
import type { Config } from './config.js';
import { openDb } from './db.js';
import { HttpError, fail } from './http.js';
import { registerLayoutRoutes } from './layouts/routes.js';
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

  app.setNotFoundHandler((_request, reply) => fail(reply, 404, 'not_found', 'Not found'));

  await app.register(cookie);
  await app.register(multipart);
  registerGuard(app);
  registerAuthRoutes(app);
  registerSettingsRoutes(app);
  registerLayoutRoutes(app);

  return app;
}
