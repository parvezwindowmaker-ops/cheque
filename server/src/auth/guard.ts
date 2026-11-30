import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http.js';
import { SESSION_COOKIE, touchSession, type SessionInfo } from './sessions.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** The logged-in account. Set on every guarded route. */
    accountId: number;
    session: SessionInfo | null;
  }
}

// Reachable without a session. Everything else under /api needs one.
const PUBLIC = new Set(['/api/auth/state', '/api/auth/login', '/api/auth/register']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function registerGuard(app: FastifyInstance): void {
  app.decorateRequest('accountId', 0);
  app.decorateRequest('session', null);

  app.addHook('onRequest', async (request) => {
    const path = request.url.split('?')[0];
    if (!path.startsWith('/api/')) return;

    const session = touchSession(app.db, request.cookies[SESSION_COOKIE], app.now());
    request.session = session;
    if (session) request.accountId = session.accountId;
    if (PUBLIC.has(path)) return;

    if (!session) throw new HttpError(401, 'not_logged_in', 'Please log in');
    // A page on another site cannot read this token, so it cannot forge a change.
    if (!SAFE_METHODS.has(request.method) && request.headers['x-csrf-token'] !== session.csrf) {
      throw new HttpError(403, 'csrf', 'This request could not be verified. Reload the page and try again.');
    }
  });
}
