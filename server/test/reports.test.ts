import ExcelJS from 'exceljs';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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

describe('printed cheques Excel export', () => {
  const print = (s: Session, ids: number[]) =>
    app.inject({ method: 'POST', url: '/api/cheques/printed', headers: authHeaders(s), payload: { ids } });
  const readWorkbook = async (raw: Buffer) => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(raw as unknown as ArrayBuffer);
    return book;
  };

  it('exports only printed cheques and their parties across two sheets, keeping leading zeros and account numbers as text', async () => {
    const rtgs = await add(a, {
      partyName: 'HP Power Pvt Ltd',
      amountPaise: 125050,
      date: '2026-03-10',
      chequeNo: '004578',
      isRtgs: true,
      billNo: 'INV-99',
      beneficiary: {
        name: 'HP Power Pvt Ltd', accountNo: '50100012345678', accountType: 'Current',
        bankName: 'HDFC Bank', ifsc: 'HDFC0001234', mobile: '9876543210',
      },
    });
    const second = await add(a, {
      partyName: 'hp  power pvt ltd',
      amountPaise: 74950,
      date: '2026-03-15',
      chequeNo: '004579',
      purpose: 'March settlement',
    });
    // The four cheques from beforeEach (Rajesh Collection, Manoj Singh) are not printed, so they must not appear.
    await print(a, [rtgs.id, second.id]);

    const res = await get(a, '/api/reports/printed-cheques.xlsx');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(res.headers['content-disposition']).toContain('chequeleaf-printed-parties-');
    expect(res.headers['cache-control']).toBe('private, no-store');

    const book = await readWorkbook(res.rawPayload);
    expect(book.worksheets.map((w) => w.name)).toEqual(['Parties Summary', 'Cheques']);

    const summary = book.getWorksheet('Parties Summary')!;
    expect(summary.rowCount).toBe(3); // header + 1 printed party + Total row
    expect(summary.getRow(2).values).toEqual([
      undefined, 'HP Power Pvt Ltd', 2, 2000, '10/03/2026', '15/03/2026',
      'HP Power Pvt Ltd', 'Current', '50100012345678', 'HDFC Bank', 'HDFC0001234', '9876543210',
    ]);
    expect(summary.getRow(3).values).toEqual([undefined, 'Total', 2, 2000]);

    const cheques = book.getWorksheet('Cheques')!;
    expect(cheques.rowCount).toBe(4); // header + 2 printed cheques + Total row
    expect(cheques.getRow(2).getCell(1).value).toBe('15/03/2026');
    expect(cheques.getRow(2).getCell(2).value).toBe('hp power pvt ltd');
    expect(cheques.getRow(2).getCell(3).value).toBe(749.5);
    expect(cheques.getRow(2).getCell(4).value).toBe('004579');
    expect(cheques.getRow(3).getCell(4).value).toBe('004578');
    expect(cheques.getRow(3).getCell(6).value).toBe('Yes');
    expect(cheques.getRow(3).getCell(12).value).toBe('50100012345678');
    expect(cheques.getRow(3).getCell(16).value).toBe('INV-99');
    expect(cheques.getRow(4).getCell(3).value).toBe(2000);
  });

  it('excludes printed cheques that are later cancelled, honors date/search filters, and isolates accounts', async () => {
    const c1 = await add(a, { partyName: 'Alpha Traders', amountPaise: 50000, date: '2026-01-10', chequeNo: '100001' });
    const c2 = await add(a, { partyName: 'Beta Supplies', amountPaise: 80000, date: '2026-02-20', chequeNo: '100002' });
    const c3 = await add(a, { partyName: 'Gamma Works', amountPaise: 90000, date: '2026-02-25', chequeNo: '100003' });
    await print(a, [c1.id, c2.id, c3.id]);
    await app.inject({ method: 'POST', url: `/api/cheques/${c3.id}/cancel`, headers: authHeaders(a) });

    const feb = await readWorkbook((await get(a, '/api/reports/printed-cheques.xlsx?from=2026-02-01&to=2026-02-28')).rawPayload);
    const febParties = feb.getWorksheet('Parties Summary')!;
    expect(febParties.rowCount).toBe(3); // header + Beta Supplies + Total
    expect(febParties.getRow(2).getCell(1).value).toBe('Beta Supplies');

    const other = await registerAndLogin(app, 'second');
    const empty = await readWorkbook((await get(other, '/api/reports/printed-cheques.xlsx')).rawPayload);
    expect(empty.getWorksheet('Parties Summary')!.rowCount).toBe(1); // header only
    expect(empty.getWorksheet('Cheques')!.rowCount).toBe(1);

    expect((await app.inject({ method: 'GET', url: '/api/reports/printed-cheques.xlsx' })).statusCode).toBe(401);
  });
});
