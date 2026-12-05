import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { Config } from '../src/config.js';

export interface Session {
  cookie: string;
  csrf: string;
}

export async function makeApp(opts: { now?: () => number; webDir?: string | null; config?: Partial<Config> } = {}): Promise<{
  app: FastifyInstance;
  dataDir: string;
  close(): Promise<void>;
}> {
  const dataDir = mkdtempSync(join(tmpdir(), 'chequeleaf-test-'));
  const app = await buildApp({
    config: {
      port: 0, host: '127.0.0.1', dataDir, webDir: opts.webDir ?? null, clientIpHeader: null, https: false,
      ...opts.config,
    },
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

/** Builds a multipart/form-data body holding one file, for `app.inject`. */
export function fileUpload(fileName: string, contentType: string, content: Buffer): {
  payload: Buffer;
  headers: Record<string, string>;
} {
  const boundary = '----chequeleaftest';
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    payload: Buffer.concat([head, content, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

export const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
export const JPEG_TINY = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xff, 0xd9]);

/** A valid cheque as the web app would send it. */
export function chequeBody(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    date: '2026-01-05',
    partyName: 'HP Power Pvt Ltd.',
    amountPaise: 105490800,
    chequeNo: '',
    crossing: 'ac_payee',
    purpose: 'Against Bill No. 30',
    isRtgs: false,
    billNo: '',
    beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' },
    layoutId: null,
    ...over,
  };
}
