import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isLocalAddress } from '../src/auth/local.js';
import { PASSWORD, authHeaders, cookieFrom, makeApp, registerAndLogin } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let clock: number;

beforeEach(async () => {
  clock = 1_800_000_000_000;
  const made = await makeApp({ now: () => clock });
  app = made.app;
  close = made.close;
});
afterEach(() => close());

const state = async (cookie?: string, remoteAddress?: string) =>
  (await app.inject({ method: 'GET', url: '/api/auth/state', headers: cookie ? { cookie } : {}, remoteAddress })).json();
const login = (username: string, password: string, remoteAddress?: string) =>
  app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password }, remoteAddress });
const register = (username: string, remoteAddress?: string) => app.inject({
  method: 'POST', url: '/api/auth/register', payload: { businessName: `${username} traders`, username, password: PASSWORD },
  remoteAddress,
});
/** Another computer on the office network. */
const OFFICE_PC = '192.168.1.20';
const HOUR = 3_600_000;

describe('accounts and login', () => {
  it('starts with no accounts', async () => {
    expect(await state()).toEqual({ hasAccounts: false, account: null, csrfToken: null, canRegister: true });
  });

  it('registers an account and logs it in', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { businessName: 'Acme', username: 'owner', password: PASSWORD },
    });
    expect(res.statusCode).toBe(201);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/cl_session=.+HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).not.toMatch(/Secure/);
    expect(res.headers['strict-transport-security']).toBeUndefined();
    const s = await state(cookieFrom(res.headers['set-cookie']));
    expect(s.hasAccounts).toBe(true);
    expect(s.account).toMatchObject({ username: 'owner', businessName: 'Acme' });
    expect(typeof s.csrfToken).toBe('string');
  });

  it('refuses a password shorter than 8 characters', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { businessName: 'Acme', username: 'owner', password: 'abc1234' },
    });
    expect(res.statusCode).toBe(400);
    expect((await state()).hasAccounts).toBe(false);
  });

  it('refuses a username that is taken, whatever its case', async () => {
    await registerAndLogin(app, 'owner');
    const res = await app.inject({
      method: 'POST', url: '/api/auth/register',
      payload: { businessName: 'Other', username: 'OWNER', password: PASSWORD },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('username_taken');
  });

  it('stores a hash, never the password', async () => {
    await registerAndLogin(app, 'owner');
    const row = app.db.prepare('SELECT password_hash FROM accounts').get() as { password_hash: string };
    expect(row.password_hash.startsWith('scrypt$')).toBe(true);
    expect(row.password_hash).not.toContain(PASSWORD);
  });

  it('refuses a wrong password', async () => {
    await registerAndLogin(app, 'owner');
    const res = await login('owner', 'wrong-password');
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('bad_login');
  });

  it('logs in with the right password', async () => {
    await registerAndLogin(app, 'owner');
    const res = await login('owner', PASSWORD);
    expect(res.statusCode).toBe(200);
    expect((await state(cookieFrom(res.headers['set-cookie']))).account.username).toBe('owner');
  });

  it('locks a username for a minute after 5 failures', async () => {
    await registerAndLogin(app, 'owner');
    for (let n = 0; n < 5; n++) expect((await login('owner', 'wrong-password')).statusCode).toBe(401);
    const locked = await login('owner', PASSWORD);
    expect(locked.statusCode).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    clock += 61_000;
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
  });
});

describe('opened to the office network', () => {
  it('lets the first account be made from any computer', async () => {
    expect((await state(undefined, OFFICE_PC)).canRegister).toBe(true);
    expect((await register('owner', OFFICE_PC)).statusCode).toBe(201);
  });

  it('makes further accounts only on the computer ChequeLeaf runs on', async () => {
    await registerAndLogin(app, 'owner');
    expect((await state(undefined, OFFICE_PC)).canRegister).toBe(false);
    const refused = await register('second', OFFICE_PC);
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('register_local_only');
    expect((await state()).canRegister).toBe(true);
    expect((await register('second')).statusCode).toBe(201);
  });

  it('locks a username only on the computer the wrong passwords came from', async () => {
    await registerAndLogin(app, 'owner');
    for (let n = 0; n < 5; n++) expect((await login('owner', 'wrong-password', OFFICE_PC)).statusCode).toBe(401);
    expect((await login('owner', PASSWORD, OFFICE_PC)).statusCode).toBe(429);
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
    // A good login elsewhere does not lift the lock where the guessing happened.
    expect((await login('owner', PASSWORD, OFFICE_PC)).statusCode).toBe(429);
  });

  it('knows which addresses are this computer', () => {
    for (const ip of ['127.0.0.1', '127.1.2.3', '::1', '::ffff:127.0.0.1']) expect(isLocalAddress(ip)).toBe(true);
    for (const ip of [OFFICE_PC, '::ffff:192.168.1.20', 'fe80::1', '']) expect(isLocalAddress(ip)).toBe(false);
  });
});

describe('behind a Cloudflare tunnel', () => {
  // Every request reaches ChequeLeaf from cloudflared on the same computer, so the visitor's address comes from the
  // header Cloudflare sets. A request without it came another way, such as an SSH tunnel to the server.
  beforeEach(async () => {
    await close();
    const made = await makeApp({ now: () => clock, config: { clientIpHeader: 'cf-connecting-ip', https: true } });
    app = made.app;
    close = made.close;
  });

  const VISITOR = '203.0.113.7';
  const viaTunnel = (from: string) => ({ remoteAddress: '127.0.0.1', headers: { 'cf-connecting-ip': from } });
  const tunnelRegister = (username: string, from = VISITOR) => app.inject({
    method: 'POST', url: '/api/auth/register', ...viaTunnel(from),
    payload: { businessName: `${username} traders`, username, password: PASSWORD },
  });
  const tunnelLogin = (password: string, from: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', ...viaTunnel(from), payload: { username: 'owner', password } });

  it('makes even the first account only on the server computer', async () => {
    const seen = (await app.inject({ method: 'GET', url: '/api/auth/state', ...viaTunnel(VISITOR) })).json();
    expect(seen.canRegister).toBe(false);
    const refused = await tunnelRegister('intruder');
    expect(refused.statusCode).toBe(403);
    expect(refused.json().error.code).toBe('register_local_only');
    expect((await state()).canRegister).toBe(true);
    expect((await register('owner')).statusCode).toBe(201);
  });

  it('locks a username only for the visitor who guessed wrong', async () => {
    await registerAndLogin(app, 'owner');
    for (let n = 0; n < 5; n++) expect((await tunnelLogin('wrong-password', VISITOR)).statusCode).toBe(401);
    expect((await tunnelLogin(PASSWORD, VISITOR)).statusCode).toBe(429);
    expect((await tunnelLogin(PASSWORD, '198.51.100.4')).statusCode).toBe(200);
  });

  it('sends the login cookie over HTTPS only', async () => {
    const res = await register('owner');
    expect(String(res.headers['set-cookie'])).toMatch(/Secure/);
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000');
  });
});

describe('request guards', () => {
  it('refuses a guarded route without a session', async () => {
    const res = await app.inject({
      method: 'POST', url: '/api/auth/password',
      payload: { oldPassword: PASSWORD, newPassword: 'another-pass-1' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('refuses a change without the anti-forgery token', async () => {
    const session = await registerAndLogin(app);
    const res = await app.inject({
      method: 'POST', url: '/api/auth/password', headers: { cookie: session.cookie },
      payload: { oldPassword: PASSWORD, newPassword: 'another-pass-1' },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('csrf');
  });

  it('changes the password only with the old one', async () => {
    const session = await registerAndLogin(app, 'owner');
    const change = (oldPassword: string) => app.inject({
      method: 'POST', url: '/api/auth/password', headers: authHeaders(session),
      payload: { oldPassword, newPassword: 'another-pass-1' },
    });
    const bad = await change('not-the-old-one');
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error.code).toBe('bad_password');
    expect((await change(PASSWORD)).statusCode).toBe(200);
    expect((await login('owner', 'another-pass-1')).statusCode).toBe(200);
    expect((await login('owner', PASSWORD)).statusCode).toBe(401);
  });

  it('ends the session on logout', async () => {
    const session = await registerAndLogin(app);
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeaders(session) });
    expect(res.statusCode).toBe(200);
    expect((await state(session.cookie)).account).toBeNull();
  });

  it('expires a session after 12 idle hours', async () => {
    const session = await registerAndLogin(app);
    clock += 12 * HOUR + 1000;
    expect((await state(session.cookie)).account).toBeNull();
    const res = await app.inject({
      method: 'POST', url: '/api/auth/password', headers: authHeaders(session),
      payload: { oldPassword: PASSWORD, newPassword: 'another-pass-1' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('keeps a session alive while it is used', async () => {
    const session = await registerAndLogin(app);
    clock += 11 * HOUR;
    expect((await state(session.cookie)).account).not.toBeNull();
    clock += 12 * HOUR - 1000;
    expect((await state(session.cookie)).account).not.toBeNull();
  });

  it('clears out sessions that have run out when someone logs in', async () => {
    await registerAndLogin(app, 'owner');
    const sessions = () => (app.db.prepare('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n;
    expect(sessions()).toBe(1);
    clock += 12 * HOUR + 1000;
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
    expect(sessions()).toBe(1);
  });

  it('answers unknown API paths with a JSON 404', async () => {
    const session = await registerAndLogin(app);
    const res = await app.inject({ method: 'GET', url: '/api/nope', headers: { cookie: session.cookie } });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('not_found');
  });
});

describe('review findings', () => {
  it('guards an API address however its letters are encoded', async () => {
    const session = await registerAndLogin(app);
    expect((await app.inject({ method: 'GET', url: '/%61pi/auth/state' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/%61pi/nope' })).statusCode).toBe(401);
    const noCookie = await app.inject({ method: 'POST', url: '/%61pi/auth/password', payload: { oldPassword: PASSWORD, newPassword: 'another-pass-1' } });
    expect(noCookie.statusCode).toBe(401);
    const noToken = await app.inject({
      method: 'POST', url: '/%61pi/auth/password', headers: { cookie: session.cookie },
      payload: { oldPassword: PASSWORD, newPassword: 'another-pass-1' },
    });
    expect(noToken.statusCode).toBe(403);
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
  });

  it('holds the lock when many wrong passwords arrive at once', async () => {
    await registerAndLogin(app, 'owner');
    const results = await Promise.all(Array.from({ length: 30 }, () => login('owner', 'wrong-password')));
    const codes = results.map((r) => r.statusCode);
    expect(codes.filter((c) => c === 401)).toHaveLength(5);
    expect(codes.filter((c) => c === 429)).toHaveLength(25);
    expect((await login('owner', PASSWORD)).statusCode).toBe(429);
    clock += 61_000;
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
  });

  it('does not count a correct login that arrives beside wrong ones', async () => {
    await registerAndLogin(app, 'owner');
    const [good, ...bad] = await Promise.all([login('owner', PASSWORD), login('owner', 'wrong-1'), login('owner', 'wrong-2')]);
    expect(good.statusCode).toBe(200);
    expect(bad.map((r) => r.statusCode)).toEqual([401, 401]);
    expect((await login('owner', PASSWORD)).statusCode).toBe(200);
  });
});
