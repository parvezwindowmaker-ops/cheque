import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeApp, registerAndLogin } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let webDir: string;

beforeEach(async () => {
  webDir = mkdtempSync(join(tmpdir(), 'chequeleaf-web-'));
  writeFileSync(join(webDir, 'index.html'), '<!doctype html><title>ChequeLeaf test page</title>');
  mkdirSync(join(webDir, 'assets'));
  writeFileSync(join(webDir, 'assets', 'app.js'), 'console.log(1)');
  ({ app, close } = await makeApp({ webDir }));
});
afterEach(async () => {
  await close();
  rmSync(webDir, { recursive: true, force: true });
});

it('serves the web app for a screen address', async () => {
  const res = await app.inject({ method: 'GET', url: '/register' });
  expect(res.statusCode).toBe(200);
  expect(res.headers['content-type']).toContain('text/html');
  expect(res.body).toContain('ChequeLeaf test page');
});

it('serves the files of the web app', async () => {
  const res = await app.inject({ method: 'GET', url: '/assets/app.js' });
  expect(res.statusCode).toBe(200);
  expect(res.body).toBe('console.log(1)');
});

it('answers 404 for a file that does not exist', async () => {
  expect((await app.inject({ method: 'GET', url: '/assets/missing.js' })).statusCode).toBe(404);
});

it('never answers an API address with the web page', async () => {
  const session = await registerAndLogin(app);
  const res = await app.inject({ method: 'GET', url: '/api/nope', headers: { cookie: session.cookie } });
  expect(res.statusCode).toBe(404);
  expect(res.headers['content-type']).toContain('application/json');
  const loggedOut = await app.inject({ method: 'GET', url: '/api/nope' });
  expect(loggedOut.statusCode).toBe(401);
  expect(loggedOut.body).not.toContain('ChequeLeaf test page');
});

it('sends headers that stop the page being framed or loading outside scripts', async () => {
  const res = await app.inject({ method: 'GET', url: '/register' });
  expect(res.headers['x-frame-options']).toBe('DENY');
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(String(res.headers['content-security-policy'])).toContain("script-src 'self'");
});
