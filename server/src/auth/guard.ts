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

/** The path as the router reads it, lower-cased, for addresses that match no route at all. */
function decoded(url: string): string {
  const path = url.split('?')[0];
  try {
    return decodeURIComponent(path).toLowerCase();
  } catch {
    return path.toLowerCase();
  }
}

export function registerGuard(app: FastifyInstance): void {
  app.decorateRequest('accountId', 0);
  app.decorateRequest('session', null);

  app.addHook('onRequest', async (request) => {
    // The decision rests on the route the request was matched to, not on the address as typed:
    // "/%61pi/layouts" is routed to /api/layouts and must be guarded like it.
    const route = request.routeOptions.url ?? '';
    if (!route.startsWith('/api/') && !decoded(request.url).startsWith('/api/')) return;

    const session = touchSession(app.db, request.cookies[SESSION_COOKIE], app.now());
    request.session = session;
    if (session) request.accountId = session.accountId;
    if (PUBLIC.has(route)) return;

    if (!session) throw new HttpError(401, 'not_logged_in', 'Please log in');
    // A page on another site cannot read this token, so it cannot forge a change.
    if (!SAFE_METHODS.has(request.method) && request.headers['x-csrf-token'] !== session.csrf) {
      throw new HttpError(403, 'csrf', 'This request could not be verified. Reload the page and try again.');
    }
  });
}
