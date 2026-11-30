import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SAMPLE_HEADINGS } from '../src/imports/parse.js';
import { authHeaders, chequeBody, fileUpload, makeApp, registerAndLogin, type Session } from './helpers.js';

let app: FastifyInstance;
let close: () => Promise<void>;
let a: Session;

beforeEach(async () => {
  ({ app, close } = await makeApp());
  a = await registerAndLogin(app, 'owner');
});
afterEach(() => close());

const call = (s: Session, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: authHeaders(s), payload: payload as object | undefined });
const preview = (s: Session, fileName: string, content: Buffer | string) => {
  const file = fileUpload(fileName, 'application/octet-stream', Buffer.from(content));
  return app.inject({
    method: 'POST', url: '/api/imports/preview', headers: { ...authHeaders(s), ...file.headers }, payload: file.payload,
  });
};
const total = async (s: Session) => (await call(s, 'GET', '/api/cheques')).json().total as number;
const threeRows = [
  chequeBody({ partyName: 'Rajesh Collection', amountPaise: 183600000 }),
  chequeBody({ partyName: 'Manoj Singh', amountPaise: 4500000 }),
  chequeBody({ partyName: 'Ranjan Singh', amountPaise: 4000000 }),
];
const confirm = (s: Session, rows: unknown[], layoutId: number | null = null) =>
  call(s, 'POST', '/api/imports', { fileName: 'january.csv', layoutId, rows });

describe('checking an uploaded list', () => {
  it('shows the rows and saves nothing', async () => {
    const res = await preview(a, 'list.csv', 'Name,Amount\nRajesh Collection,1836000\nManoj Singh,ten\n');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ fileName: 'list.csv', validCount: 1, errorCount: 1 });
    expect(res.json().rows).toHaveLength(2);
    expect(await total(a)).toBe(0);
    expect((await call(a, 'GET', '/api/imports')).json()).toEqual([]);
  });

  it('refuses a file over 5 MB', async () => {
    const res = await preview(a, 'big.csv', Buffer.concat([Buffer.from('Name,Amount\n'), Buffer.alloc(5 * 1024 * 1024 + 1, 0x41)]));
    expect(res.statusCode).toBe(413);
  });

  it('refuses a file type it does not read', async () => {
    const res = await preview(a, 'list.txt', 'Name,Amount\nA,500\n');
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe('unsupported_type');
  });

  it('explains when the needed columns are missing', async () => {
    const res = await preview(a, 'list.csv', 'Amount\n500\n');
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('missing_columns');
  });
});

describe('adding the checked rows', () => {
  it('adds every row as an unprinted cheque of that upload', async () => {
    const res = await confirm(a, threeRows);
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ added: 3 });
    const { importId } = res.json();
    const list = (await call(a, 'GET', `/api/cheques?importId=${importId}`)).json();
    expect(list.total).toBe(3);
    expect(list.items.every((c: { importId: number; status: string }) => c.importId === importId && c.status === 'not_printed')).toBe(true);
    expect((await call(a, 'GET', '/api/parties?q=singh')).json()).toHaveLength(2);
  });

  it('gives every row the chosen layout', async () => {
    const layout = (await call(a, 'POST', '/api/layouts', { name: 'HDFC' })).json();
    await confirm(a, threeRows, layout.id);
    const list = (await call(a, 'GET', '/api/cheques')).json();
    expect(list.items.every((c: { layoutId: number }) => c.layoutId === layout.id)).toBe(true);
  });

  it('checks the rows again and saves none if one is wrong', async () => {
    const res = await confirm(a, [...threeRows, chequeBody({ amountPaise: 50 })]);
    expect(res.statusCode).toBe(400);
    expect(await total(a)).toBe(0);
    expect((await call(a, 'GET', '/api/imports')).json()).toEqual([]);
  });

  it('refuses an empty list', async () => {
    expect((await confirm(a, [])).statusCode).toBe(400);
  });

  it('lists past uploads with how many cheques are still unprinted', async () => {
    const { importId } = (await confirm(a, threeRows)).json();
    const first = (await call(a, 'GET', `/api/cheques?importId=${importId}`)).json().items[0];
    await call(a, 'POST', '/api/cheques/printed', { ids: [first.id] });
    const uploads = (await call(a, 'GET', '/api/imports')).json();
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatchObject({ id: importId, fileName: 'january.csv', rowCount: 3, unprintedCount: 2 });
    expect(typeof uploads[0].createdAt).toBe('string');
  });
});

describe('undoing an upload', () => {
  it('removes only that upload’s unprinted cheques', async () => {
    const typed = (await call(a, 'POST', '/api/cheques', chequeBody({ partyName: 'Typed By Hand' }))).json().cheque;
    expect(typed.importId).toBeNull();
    const { importId } = (await confirm(a, threeRows)).json();
    const first = (await call(a, 'GET', `/api/cheques?importId=${importId}`)).json().items[0];
    await call(a, 'POST', '/api/cheques/printed', { ids: [first.id] });

    const res = await call(a, 'DELETE', `/api/imports/${importId}/unprinted`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ removed: 2 });
    const left = (await call(a, 'GET', '/api/cheques')).json();
    expect(left.total).toBe(2);
    expect(left.items.map((c: { partyName: string }) => c.partyName).sort()).toEqual([first.partyName, 'Typed By Hand'].sort());
  });
});

describe('the sample file', () => {
  it('downloads as CSV with the expected headings', async () => {
    const res = await call(a, 'GET', '/api/imports/sample.csv');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body.split(/\r?\n/)[0]).toBe(SAMPLE_HEADINGS);
    expect((await preview(a, 'sample.csv', res.body)).json().validCount).toBe(1);
  });
});

describe('another account', () => {
  it('cannot see or undo an upload it does not own', async () => {
    const { importId } = (await confirm(a, threeRows)).json();
    const b = await registerAndLogin(app, 'second');
    expect((await call(b, 'DELETE', `/api/imports/${importId}/unprinted`)).statusCode).toBe(404);
    expect((await call(b, 'GET', '/api/imports')).json()).toEqual([]);
    expect(await total(a)).toBe(3);
  });

  it('cannot add rows to a layout it does not own', async () => {
    const layout = (await call(a, 'POST', '/api/layouts', { name: 'HDFC' })).json();
    const b = await registerAndLogin(app, 'second');
    expect((await confirm(b, threeRows, layout.id)).statusCode).toBe(400);
    expect(await total(b)).toBe(0);
  });
});
