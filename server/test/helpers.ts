import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';

export interface Session {
  cookie: string;
  csrf: string;
}

export async function makeApp(opts: { now?: () => number; webDir?: string | null } = {}): Promise<{
  app: FastifyInstance;
  dataDir: string;
  close(): Promise<void>;
}> {
  const dataDir = mkdtempSync(join(tmpdir(), 'chequeleaf-test-'));
  const app = await buildApp({
    config: { port: 0, host: '127.0.0.1', dataDir, webDir: opts.webDir ?? null },
    now: opts.now,
  });
  return {
    app,
    dataDir,
    async close() {
      await app.close();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function cookieFrom(setCookie: string | string[] | undefined): string {
  const first = Array.isArray(setCookie) ? setCookie[0] : setCookie ?? '';
  return first.split(';')[0];
}

export const PASSWORD = 'correct-horse-9';

export async function registerAndLogin(app: FastifyInstance, username = 'owner'): Promise<Session> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { businessName: `${username} traders`, username, password: PASSWORD },
  });
  if (res.statusCode !== 201) throw new Error(`register failed: ${res.statusCode} ${res.body}`);
  return { cookie: cookieFrom(res.headers['set-cookie']), csrf: res.json().csrfToken };
}

export function authHeaders(session: Session): Record<string, string> {
  return { cookie: session.cookie, 'x-csrf-token': session.csrf };
}
