import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Cheque } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { authHeaders, chequeBody, makeApp, registerAndLogin, type Session } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let a: Session;

beforeEach(async () => {
  ({ app, close } = await makeApp());
  a = await registerAndLogin(app, 'owner');
});
afterEach(() => close());

const call = (s: Session, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: authHeaders(s), payload: payload as object | undefined });
const post = (s: Session, over: Record<string, unknown> = {}) => call(s, 'POST', '/api/cheques', chequeBody(over));
const add = async (s: Session, over: Record<string, unknown> = {}): Promise<Cheque> => (await post(s, over)).json().cheque;
const list = async (s: Session, query = ''): Promise<{ items: Cheque[]; total: number }> =>
  (await call(s, 'GET', `/api/cheques${query}`)).json();
const beneficiary = { name: 'HP Power', accountNo: '50100012345678', accountType: 'Current', bankName: 'HDFC Bank', ifsc: 'HDFC0001234', mobile: '9000000000' };

describe('recording cheques', () => {
  it('creates a cheque that is not yet printed', async () => {
    const res = await post(a);
    expect(res.statusCode).toBe(201);
    expect(res.json().duplicateChequeNo).toBe(false);
    expect(res.json().cheque).toMatchObject({
      ...chequeBody(), status: 'not_printed', printedAt: null, importId: null,
    });
  });

  it('accepts amounts from one rupee to the limit and nothing else', async () => {
    expect((await post(a, { amountPaise: 99 })).statusCode).toBe(400);
    expect((await post(a, { amountPaise: 100 })).statusCode).toBe(201);
    expect((await post(a, { amountPaise: 999999999999 })).statusCode).toBe(201);
    expect((await post(a, { amountPaise: 1000000000000 })).statusCode).toBe(400);
    expect((await post(a, { amountPaise: 100.5 })).statusCode).toBe(400);
    expect((await post(a, { amountPaise: '500' })).statusCode).toBe(400);
  });

  it('accepts a cheque number of exactly six digits, or none', async () => {
    expect((await post(a, { chequeNo: '12345' })).statusCode).toBe(400);
    expect((await post(a, { chequeNo: '1234567' })).statusCode).toBe(400);
    expect((await post(a, { chequeNo: '12a456' })).statusCode).toBe(400);
    expect((await post(a, { chequeNo: '' })).statusCode).toBe(201);
    expect((await post(a, { chequeNo: '004578' })).json().cheque.chequeNo).toBe('004578');
  });

  it('refuses a date that does not exist and a blank party', async () => {
    expect((await post(a, { date: '2026-02-30' })).statusCode).toBe(400);
    expect((await post(a, { date: '05/01/2026' })).statusCode).toBe(400);
    expect((await post(a, { partyName: '   ' })).statusCode).toBe(400);
  });

  it('warns about a repeated cheque number without refusing it', async () => {
    await post(a, { chequeNo: '124578' });
    const res = await post(a, { chequeNo: '124578', partyName: 'Someone Else' });
    expect(res.statusCode).toBe(201);
    expect(res.json().duplicateChequeNo).toBe(true);
  });

  it('accepts only a layout that belongs to the account', async () => {
    const mine = (await call(a, 'POST', '/api/layouts', { name: 'HDFC' })).json();
    expect((await add(a, { layoutId: mine.id })).layoutId).toBe(mine.id);
    const b = await registerAndLogin(app, 'second');
    const res = await post(b, { layoutId: mine.id });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('bad_layout');
  });
});

describe('the clock', () => {
  it('stamps typed and uploaded cheques with the app clock', async () => {
    const clocked = await makeApp({ now: () => 1_800_000_000_000 });
    try {
      const s = await registerAndLogin(clocked.app, 'owner');
      const headers = authHeaders(s);
      await clocked.app.inject({ method: 'POST', url: '/api/cheques', headers, payload: chequeBody() });
      await clocked.app.inject({
        method: 'POST', url: '/api/imports', headers, payload: { fileName: 'list.csv', layoutId: null, rows: [chequeBody()] },
      });
      const rows = clocked.app.db.prepare('SELECT created_at FROM cheques').all() as { created_at: number }[];
      expect(rows.map((r) => r.created_at)).toEqual([1_800_000_000_000, 1_800_000_000_000]);
    } finally {
      await clocked.close();
    }
  });
});

describe('parties', () => {
  const parties = async (s: Session, q: string) => (await call(s, 'GET', `/api/parties?q=${q}`)).json();

  it('keeps one party however the name is spaced or cased', async () => {
    await post(a, { partyName: 'HP Power ' });
    await post(a, { partyName: 'hp  power' });
    const found = await parties(a, 'hp');
    expect(found).toHaveLength(1);
    expect(found[0].name).toBe('HP Power');
  });

  it('remembers beneficiary details from an RTGS cheque', async () => {
    await post(a, { partyName: 'HP Power', isRtgs: true, beneficiary });
    expect((await parties(a, 'power'))[0].beneficiary).toEqual(beneficiary);
    await post(a, { partyName: 'HP Power' });
    expect((await parties(a, 'power'))[0].beneficiary).toEqual(beneficiary);
  });

  it('lets beneficiary details be corrected', async () => {
    await post(a, { partyName: 'HP Power' });
    const [party] = await parties(a, 'hp');
    const res = await call(a, 'PUT', `/api/parties/${party.id}`, { beneficiary: { ...beneficiary, ifsc: 'HDFC0009999' } });
    expect(res.statusCode).toBe(200);
    expect((await parties(a, 'hp'))[0].beneficiary.ifsc).toBe('HDFC0009999');
  });

  it('searches by any part of the name', async () => {
    await post(a, { partyName: 'Rajesh Collection' });
    await post(a, { partyName: 'Manoj Singh' });
    expect((await parties(a, 'COLL')).map((p: { name: string }) => p.name)).toEqual(['Rajesh Collection']);
    expect(await parties(a, '')).toHaveLength(2);
  });
});

describe('the register', () => {
  it('lists newest first, 50 to a page', async () => {
    for (let n = 1; n <= 60; n++) {
      await post(a, { date: `2026-01-${String((n % 28) + 1).padStart(2, '0')}`, partyName: `Party ${n}` });
    }
    const page1 = await list(a);
    expect(page1.total).toBe(60);
    expect(page1.items).toHaveLength(50);
    expect(page1.items[0].date).toBe('2026-01-28');
    const page2 = await list(a, '?page=2');
    expect(page2.items).toHaveLength(10);
    const dates = [...page1.items, ...page2.items].map((c) => c.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it('filters by party, cheque number, dates and status', async () => {
    const first = await add(a, { partyName: 'Rajesh Collection', chequeNo: '124578', date: '2026-01-01' });
    await add(a, { partyName: 'Manoj Singh', chequeNo: '163848', date: '2026-02-05' });
    await call(a, 'POST', '/api/cheques/printed', { ids: [first.id] });
    expect((await list(a, '?q=rajesh')).items.map((c) => c.partyName)).toEqual(['Rajesh Collection']);
    expect((await list(a, '?q=163848')).items.map((c) => c.partyName)).toEqual(['Manoj Singh']);
    expect((await list(a, '?from=2026-02-01&to=2026-02-28')).items.map((c) => c.partyName)).toEqual(['Manoj Singh']);
    expect((await list(a, '?status=printed')).items.map((c) => c.partyName)).toEqual(['Rajesh Collection']);
    expect((await list(a, '?status=not_printed')).total).toBe(1);
    expect((await list(a, '?importId=7')).total).toBe(0);
    expect((await call(a, 'GET', '/api/cheques?from=nonsense')).statusCode).toBe(400);
  });

  it('fetches one cheque', async () => {
    const c = await add(a);
    expect((await call(a, 'GET', `/api/cheques/${c.id}`)).json()).toMatchObject({ id: c.id, partyName: 'HP Power Pvt Ltd.' });
  });

  it('suggests purposes used before, most recent first', async () => {
    await post(a, { purpose: 'Rent' });
    await post(a, { purpose: 'Salary' });
    await post(a, { purpose: 'Rent' });
    await post(a, { purpose: '' });
    expect((await call(a, 'GET', '/api/cheques/purposes')).json()).toEqual(['Rent', 'Salary']);
  });
});

describe('status', () => {
  it('marks several cheques printed at once', async () => {
    const one = await add(a);
    const two = await add(a);
    const res = await call(a, 'POST', '/api/cheques/printed', { ids: [one.id, two.id] });
    expect(res.statusCode).toBe(200);
    const marked: Cheque[] = res.json();
    expect(marked.map((c) => c.status)).toEqual(['printed', 'printed']);
    expect(marked.every((c) => typeof c.printedAt === 'string' && c.printedAt.length > 0)).toBe(true);
  });

  it('lets a printed cheque be edited and keeps it printed', async () => {
    const c = await add(a);
    await call(a, 'POST', '/api/cheques/printed', { ids: [c.id] });
    const res = await call(a, 'PUT', `/api/cheques/${c.id}`, chequeBody({ amountPaise: 5000000 }));
    expect(res.statusCode).toBe(200);
    expect(res.json().cheque).toMatchObject({ amountPaise: 5000000, status: 'printed' });
  });

  it('deletes an unprinted cheque but not a printed one', async () => {
    const printed = await add(a);
    const fresh = await add(a);
    await call(a, 'POST', '/api/cheques/printed', { ids: [printed.id] });
    const refused = await call(a, 'DELETE', `/api/cheques/${printed.id}`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error.code).toBe('printed');
    expect((await call(a, 'DELETE', `/api/cheques/${fresh.id}`)).statusCode).toBe(204);
    expect((await list(a)).total).toBe(1);
  });

  it('cancels a cheque, after which it cannot be marked printed', async () => {
    const c = await add(a);
    expect((await call(a, 'POST', `/api/cheques/${c.id}/cancel`)).json().status).toBe('cancelled');
    const res = await call(a, 'POST', '/api/cheques/printed', { ids: [c.id] });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('cancelled');
  });

  it('keeps a printed cheque undeletable even after it is cancelled', async () => {
    const c = await add(a);
    await call(a, 'POST', '/api/cheques/printed', { ids: [c.id] });
    await call(a, 'POST', `/api/cheques/${c.id}/cancel`);
    expect((await call(a, 'DELETE', `/api/cheques/${c.id}`)).statusCode).toBe(409);
  });

  it('marks API responses no-store so the register grid never shows cached Not printed rows', async () => {
    const res = await call(a, 'GET', '/api/cheques');
    expect(res.headers['cache-control']).toBe('private, no-store');
  });

  it('repairs existing database rows where printed_at and status were out of step', async () => {
    const { app: firstApp, dataDir } = await makeApp();
    try {
      const s = await registerAndLogin(firstApp, 'owner');
      const one: Cheque = (await firstApp.inject({
        method: 'POST', url: '/api/cheques', headers: authHeaders(s), payload: chequeBody({ partyName: 'Party One' }),
      })).json().cheque;
      const two: Cheque = (await firstApp.inject({
        method: 'POST', url: '/api/cheques', headers: authHeaders(s), payload: chequeBody({ partyName: 'Party Two' }),
      })).json().cheque;
      await firstApp.close();

      const db = new DatabaseSync(join(dataDir, 'chequeleaf.db'));
      db.prepare(`UPDATE cheques SET status = 'not_printed', printed_at = '2026-02-01T10:00:00.000Z' WHERE id = ?`).run(one.id);
      db.prepare(`UPDATE cheques SET status = 'Printed', printed_at = NULL WHERE id = ?`).run(two.id);
      db.exec('DELETE FROM schema_version WHERE version > 8');
      db.close();

      const reopened = await buildApp({
        config: { port: 0, host: '127.0.0.1', dataDir, webDir: null, clientIpHeader: null, https: false },
      });
      try {
        const printed = (await reopened.inject({ method: 'GET', url: '/api/cheques?status=printed', headers: authHeaders(s) })).json();
        expect(printed.total).toBe(2);
        expect(printed.items.every((c: Cheque) => c.status === 'printed' && c.printedAt !== null)).toBe(true);
        const unprinted = (await reopened.inject({ method: 'GET', url: '/api/cheques?status=not_printed', headers: authHeaders(s) })).json();
        expect(unprinted.total).toBe(0);
      } finally {
        await reopened.close();
      }
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe('layouts in use', () => {
  it('refuses to delete a layout that cheques point to', async () => {
    const layout = (await call(a, 'POST', '/api/layouts', { name: 'HDFC' })).json();
    await post(a, { layoutId: layout.id });
    const res = await call(a, 'DELETE', `/api/layouts/${layout.id}`);
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('layout_in_use');
    expect((await call(a, 'GET', `/api/layouts/${layout.id}`)).statusCode).toBe(200);
  });
});

describe('another account', () => {
  it('cannot read or change cheques and parties it does not own', async () => {
    const c = await add(a, { partyName: 'Rajesh Collection' });
    const b = await registerAndLogin(app, 'second');
    expect((await call(b, 'GET', `/api/cheques/${c.id}`)).statusCode).toBe(404);
    expect((await call(b, 'PUT', `/api/cheques/${c.id}`, chequeBody())).statusCode).toBe(404);
    expect((await call(b, 'DELETE', `/api/cheques/${c.id}`)).statusCode).toBe(404);
    expect((await call(b, 'POST', `/api/cheques/${c.id}/cancel`)).statusCode).toBe(404);
    expect((await call(b, 'POST', '/api/cheques/printed', { ids: [c.id] })).statusCode).toBe(404);
    expect((await list(b)).total).toBe(0);
    expect((await call(b, 'GET', '/api/parties?q=')).json()).toEqual([]);
    expect((await call(b, 'GET', '/api/cheques/purposes')).json()).toEqual([]);
    const party = (await call(a, 'GET', '/api/parties?q=rajesh')).json()[0];
    expect((await call(b, 'PUT', `/api/parties/${party.id}`, { beneficiary })).statusCode).toBe(404);
    expect((await list(a)).items[0].status).toBe('not_printed');
  });
});
