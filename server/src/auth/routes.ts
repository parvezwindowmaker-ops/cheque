import { defaultSettings } from '@chequeleaf/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { inTransaction } from '../db.js';
import { HttpError, parseBody } from '../http.js';
import { insertStandardLayout } from '../layouts/seed.js';
import { clientIp, isLocalAddress } from './local.js';
import { clearFailures, lockedForSeconds, recordFailure } from './lockout.js';
import { DUMMY_HASH, hashPassword, verifyPassword } from './password.js';
import { SESSION_COOKIE, createSession, deleteOtherSessions, deleteSession } from './sessions.js';

const password = z.string().min(8, 'Password must be at least 8 characters').max(200);
const registerBody = z.object({
  businessName: z.string().trim().min(1).max(80),
  username: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9._-]+$/, 'Use letters, digits, dot, dash or underscore'),
  password,
});
const loginBody = z.object({ username: z.string().trim().min(1).max(40), password: z.string().min(1).max(200) });
const passwordBody = z.object({ oldPassword: z.string().min(1).max(200), newPassword: password });

type AccountRow = { id: number; business_name: string; username: string; password_hash: string };

const publicAccount = (row: AccountRow) => ({ id: row.id, businessName: row.business_name, username: row.username });

function setSessionCookie(reply: FastifyReply, token: string, secure: boolean): void {
  reply.setCookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/', secure });
}

export function registerAuthRoutes(app: FastifyInstance): void {
  const { db } = app;
  const byId = (id: number) => db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
  const byUsername = (username: string) =>
    db.prepare('SELECT * FROM accounts WHERE username = ?').get(username) as AccountRow | undefined;
  const accountCount = () => (db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }).n;
  // On an office network the first account can be made from any computer, since someone has to start. After that,
  // only the computer ChequeLeaf runs on can add accounts, so nobody else on the network can sign up. Behind a proxy
  // ChequeLeaf may be open to the whole internet, so there even the first account is made on the server computer.
  const canRegister = (ip: string) =>
    isLocalAddress(ip) || (accountCount() === 0 && app.config.clientIpHeader === null);
  const secure = app.config.https;

  app.get('/api/auth/state', async (request) => {
    const row = request.session ? byId(request.session.accountId) : undefined;
    return {
      hasAccounts: accountCount() > 0,
      account: row ? publicAccount(row) : null,
      csrfToken: row && request.session ? request.session.csrf : null,
      canRegister: canRegister(clientIp(request)),
    };
  });

  app.post('/api/auth/register', async (request, reply) => {
    const body = parseBody(registerBody, request);
    if (!canRegister(clientIp(request))) {
      throw new HttpError(403, 'register_local_only',
        'New accounts can be created only on the computer ChequeLeaf runs on. Open it there through localhost.');
    }
    if (byUsername(body.username)) throw new HttpError(409, 'username_taken', 'That username is already in use');
    const hash = await hashPassword(body.password);
    // The account and its ready-made cheque layout are made together, so no account ever starts without a layout.
    const accountId = inTransaction(db, () => {
      const result = db
        .prepare('INSERT INTO accounts (business_name, username, password_hash, settings, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(body.businessName, body.username, hash, JSON.stringify(defaultSettings(body.businessName)), app.now());
      const id = Number(result.lastInsertRowid);
      insertStandardLayout(db, id, app.now());
      return id;
    });
    const account = byId(accountId)!;
    const session = createSession(db, account.id, app.now());
    setSessionCookie(reply, session.token, secure);
    return reply.code(201).send({ account: publicAccount(account), csrfToken: session.csrf });
  });

  app.post('/api/auth/login', async (request, reply) => {
    const body = parseBody(loginBody, request);
    const ip = clientIp(request);
    const wait = lockedForSeconds(db, body.username, ip, app.now());
    if (wait > 0) {
      throw new HttpError(429, 'locked', `Too many wrong attempts. Try again in ${wait} seconds.`, {
        'retry-after': String(wait),
      });
    }
    // The attempt is counted before the slow password check, so attempts sent at the same moment
    // cannot all slip past the lock. A correct password wipes the count below.
    recordFailure(db, body.username, ip, app.now());
    const account = byUsername(body.username);
    const ok = await verifyPassword(body.password, account?.password_hash ?? DUMMY_HASH);
    if (!account || !ok) throw new HttpError(401, 'bad_login', 'Wrong username or password');
    clearFailures(db, body.username, ip);
    const session = createSession(db, account.id, app.now());
    setSessionCookie(reply, session.token, secure);
    return { account: publicAccount(account), csrfToken: session.csrf };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    if (request.session) deleteSession(db, request.session.tokenHash);
    reply.clearCookie(SESSION_COOKIE, { path: '/', secure });
    return { ok: true };
  });

  app.post('/api/auth/password', async (request) => {
    const body = parseBody(passwordBody, request);
    const account = byId(request.accountId)!;
    if (!(await verifyPassword(body.oldPassword, account.password_hash))) {
      throw new HttpError(400, 'bad_password', 'The current password is not correct');
    }
    db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(await hashPassword(body.newPassword), account.id);
    // Anyone else logged in with the old password is signed out.
    deleteOtherSessions(db, account.id, request.session!.tokenHash);
    return { ok: true };
  });
}
