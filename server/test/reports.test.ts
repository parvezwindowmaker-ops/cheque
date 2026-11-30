import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { authHeaders, chequeBody, makeApp, registerAndLogin, type Session } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let a: Session;

const get = async (s: Session, url: string) => app.inject({ method: 'GET', url, headers: authHeaders(s) });
const add = async (s: Session, over: Record<string, unknown>) =>
  (await app.inject({ method: 'POST', url: '/api/cheques', headers: authHeaders(s), payload: chequeBody(over) })).json().cheque;

beforeEach(async () => {
  ({ app, close } = await makeApp());
  a = await registerAndLogin(app, 'owner');
  await add(a, { partyName: 'Rajesh Collection', amountPaise: 183600000, date: '2026-01-01' });
  await add(a, { partyName: 'rajesh  collection', amountPaise: 221094800, date: '2026-01-04' });
  await add(a, { partyName: 'Manoj Singh', amountPaise: 4500000, date: '2026-02-05' });
  const cancelled = await add(a, { partyName: 'Manoj Singh', amountPaise: 9900, date: '2026-02-06' });
  await app.inject({ method: 'POST', url: `/api/cheques/${cancelled.id}/cancel`, headers: authHeaders(a) });
});
afterEach(() => close());

it('totals each party, largest first, leaving cancelled cheques out', async () => {
  const report = (await get(a, '/api/reports/by-party')).json();
  expect(report.rows).toEqual([
    { partyName: 'Rajesh Collection', totalPaise: 404694800, count: 2 },
    { partyName: 'Manoj Singh', totalPaise: 4500000, count: 1 },
  ]);
  expect(report).toMatchObject({ totalPaise: 409194800, count: 3 });
});

it('limits the party report to a date range', async () => {
  const report = (await get(a, '/api/reports/by-party?from=2026-02-01&to=2026-02-28')).json();
  expect(report.rows).toEqual([{ partyName: 'Manoj Singh', totalPaise: 4500000, count: 1 }]);
  expect(report).toMatchObject({ totalPaise: 4500000, count: 1 });
});

it('totals twelve months from the chosen month', async () => {
  const report = (await get(a, '/api/reports/by-month?month=1&year=2026')).json();
  expect(report.months).toHaveLength(12);
  expect(report.months[0]).toEqual({ month: '2026-01', totalPaise: 404694800 });
  expect(report.months[1]).toEqual({ month: '2026-02', totalPaise: 4500000 });
  expect(report.months[2]).toEqual({ month: '2026-03', totalPaise: 0 });
  expect(report.months[11].month).toBe('2026-12');
  expect(report.totalPaise).toBe(409194800);
});

it('runs on into the next year', async () => {
  const report = (await get(a, '/api/reports/by-month?month=11&year=2026')).json();
  expect(report.months.map((m: { month: string }) => m.month).slice(0, 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  expect(report.totalPaise).toBe(0);
});

it('refuses a month or year that makes no sense', async () => {
  expect((await get(a, '/api/reports/by-month?month=13&year=2026')).statusCode).toBe(400);
  expect((await get(a, '/api/reports/by-month?month=1&year=26')).statusCode).toBe(400);
  expect((await get(a, '/api/reports/by-month')).statusCode).toBe(400);
  expect((await get(a, '/api/reports/by-party?from=yesterday')).statusCode).toBe(400);
});

it('shows another account nothing', async () => {
  const b = await registerAndLogin(app, 'second');
  expect((await get(b, '/api/reports/by-party')).json()).toEqual({ rows: [], totalPaise: 0, count: 0 });
  const months = (await get(b, '/api/reports/by-month?month=1&year=2026')).json();
  expect(months.months.every((m: { totalPaise: number }) => m.totalPaise === 0)).toBe(true);
});
