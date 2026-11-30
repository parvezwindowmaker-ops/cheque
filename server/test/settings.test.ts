import { defaultSettings } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { authHeaders, makeApp, registerAndLogin, type Session } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let a: Session;

beforeEach(async () => {
  ({ app, close } = await makeApp());
  a = await registerAndLogin(app, 'owner');
});
afterEach(() => close());

const get = (s: Session) => app.inject({ method: 'GET', url: '/api/settings', headers: authHeaders(s) });
const put = (s: Session, payload: unknown) =>
  app.inject({ method: 'PUT', url: '/api/settings', headers: authHeaders(s), payload: payload as object });

it('starts with the standard marks and the business name given at sign-up', async () => {
  expect((await get(a)).json()).toEqual(defaultSettings('owner traders'));
});

it('saves changes', async () => {
  const changed = { ...defaultSettings('owner traders'), payeeStart: '#', textCase: 'upper', selfText: 'Self' };
  expect((await put(a, changed)).statusCode).toBe(200);
  expect((await get(a)).json()).toEqual(changed);
});

it('renames the business everywhere', async () => {
  await put(a, { ...defaultSettings('owner traders'), businessName: 'New Name' });
  const state = (await app.inject({ method: 'GET', url: '/api/auth/state', headers: { cookie: a.cookie } })).json();
  expect(state.account.businessName).toBe('New Name');
});

it('refuses a mark longer than 5 characters', async () => {
  expect((await put(a, { ...defaultSettings('x'), payeeStart: '******' })).statusCode).toBe(400);
});

it('refuses an empty self text and an unknown text style', async () => {
  expect((await put(a, { ...defaultSettings('x'), selfText: '' })).statusCode).toBe(400);
  expect((await put(a, { ...defaultSettings('x'), textCase: 'tiny' })).statusCode).toBe(400);
});

it('keeps each account to its own settings', async () => {
  const b = await registerAndLogin(app, 'second');
  await put(a, { ...defaultSettings('owner traders'), payeeStart: '#' });
  expect((await get(b)).json()).toEqual(defaultSettings('second traders'));
});

it('needs a login', async () => {
  expect((await app.inject({ method: 'GET', url: '/api/settings' })).statusCode).toBe(401);
});
