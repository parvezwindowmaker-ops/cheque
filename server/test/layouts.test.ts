import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { STANDARD_LAYOUT_NAME, defaultFields, readyLayoutFields, type Layout } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { JPEG_TINY, PNG_1X1, authHeaders, fileUpload, makeApp, registerAndLogin, type Session } from './helpers.js';

let app: FastifyInstance;
let dataDir: string;
let close: () => Promise<void>;
let a: Session;

beforeEach(async () => {
  ({ app, dataDir, close } = await makeApp());
  a = await registerAndLogin(app, 'owner');
});
afterEach(() => close());

const call = (s: Session, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, headers: authHeaders(s), payload: payload as object | undefined });
const create = async (s: Session, name = 'HDFC'): Promise<Layout> =>
  (await call(s, 'POST', '/api/layouts', { name })).json();
const fetchOne = async (s: Session, id: number): Promise<Layout> => (await call(s, 'GET', `/api/layouts/${id}`)).json();
const body = (l: Layout, change: Partial<Layout> = {}) => {
  const { name, widthMm, heightMm, font, offsetXMm, offsetYMm, front, back } = { ...l, ...change };
  return { name, widthMm, heightMm, font, offsetXMm, offsetYMm, front, back };
};
const upload = (s: Session, id: number, side: string, fileName: string, type: string, content: Buffer) => {
  const file = fileUpload(fileName, type, content);
  return app.inject({
    method: 'PUT', url: `/api/layouts/${id}/image/${side}`,
    headers: { ...authHeaders(s), ...file.headers }, payload: file.payload,
  });
};
const uploadedFiles = () => (existsSync(join(dataDir, 'uploads')) ? readdirSync(join(dataDir, 'uploads')) : []);

describe('layouts', () => {
  it('creates a layout at the standard size with every field placed', async () => {
    const res = await call(a, 'POST', '/api/layouts', { name: 'HDFC' });
    expect(res.statusCode).toBe(201);
    const l: Layout = res.json();
    expect(l).toMatchObject({
      name: 'HDFC', widthMm: 202, heightMm: 92, isDefault: false, font: 'Arial',
      offsetXMm: 0, offsetYMm: 0, design: 'standard', hasFrontImage: false, hasBackImage: false,
    });
    expect(l.front).toHaveLength(6);
    expect(l.back).toHaveLength(7);
  });

  it('starts a layout from a bank leaf when one is chosen', async () => {
    const res = await call(a, 'POST', '/api/layouts', { name: 'SBI current', template: 'sbi' });
    expect(res.statusCode).toBe(201);
    const made: Layout = res.json();
    const sbi = readyLayoutFields('sbi')!;
    expect(made).toMatchObject({ name: 'SBI current', widthMm: 202, heightMm: 92, front: sbi.front, back: sbi.back });
    expect(made.front).not.toEqual(defaultFields(202, 92).front);
    // The positions are the layout's own from then on.
    expect((await fetchOne(a, made.id)).front).toEqual(sbi.front);
  });

  it('shows the design of the leaf a layout started from', async () => {
    const sbi: Layout = (await call(a, 'POST', '/api/layouts', { name: 'SBI current', template: 'sbi' })).json();
    expect(sbi.design).toBe('sbi');
    expect((await create(a, 'Other')).design).toBe('standard');
  });

  it('changes the design shown behind a layout, and keeps it when a save leaves it out', async () => {
    const l = await create(a);
    expect((await call(a, 'PUT', `/api/layouts/${l.id}`, { ...body(l), design: 'hdfc' })).statusCode).toBe(200);
    expect((await fetchOne(a, l.id)).design).toBe('hdfc');
    expect((await call(a, 'PUT', `/api/layouts/${l.id}`, body(l, { name: 'Renamed' }))).statusCode).toBe(200);
    expect((await fetchOne(a, l.id)).design).toBe('hdfc');
    expect((await call(a, 'PUT', `/api/layouts/${l.id}`, { ...body(l), design: 'none' })).statusCode).toBe(200);
    expect((await fetchOne(a, l.id)).design).toBe('none');
    expect((await call(a, 'PUT', `/api/layouts/${l.id}`, { ...body(l), design: 'no-such-bank' })).statusCode).toBe(400);
  });

  it('refuses a ready-made layout it does not know', async () => {
    const res = await call(a, 'POST', '/api/layouts', { name: 'X', template: 'no-such-bank' });
    expect(res.statusCode).toBe(400);
  });

  it('makes a new layout the default when the account has no other', async () => {
    const [ready]: Layout[] = (await call(a, 'GET', '/api/layouts')).json();
    expect((await call(a, 'DELETE', `/api/layouts/${ready.id}`)).statusCode).toBe(204);
    expect((await create(a, 'HDFC')).isDefault).toBe(true);
  });

  it('keeps the default where it is until another layout is chosen', async () => {
    const first = await create(a, 'HDFC');
    const second = await create(a, 'SBI');
    expect(second.isDefault).toBe(false);
    expect((await call(a, 'POST', `/api/layouts/${second.id}/default`)).statusCode).toBe(200);
    expect((await fetchOne(a, second.id)).isDefault).toBe(true);
    expect((await fetchOne(a, first.id)).isDefault).toBe(false);
  });

  it('lists the account layouts', async () => {
    await create(a, 'HDFC');
    await create(a, 'SBI');
    const list: Layout[] = (await call(a, 'GET', '/api/layouts')).json();
    expect(list.map((l) => l.name)).toEqual([STANDARD_LAYOUT_NAME, 'HDFC', 'SBI']);
  });

  it('saves moved fields and the fine adjustment', async () => {
    const l = await create(a);
    l.front[0].xMm = 25.5;
    const res = await call(a, 'PUT', `/api/layouts/${l.id}`, body(l, { offsetXMm: 1.5, name: 'HDFC current' }));
    expect(res.statusCode).toBe(200);
    const saved = await fetchOne(a, l.id);
    expect(saved.front[0].xMm).toBe(25.5);
    expect(saved.offsetXMm).toBe(1.5);
    expect(saved.name).toBe('HDFC current');
  });

  it('refuses values outside the limits', async () => {
    const l = await create(a);
    const put = (change: Partial<Layout>) => call(a, 'PUT', `/api/layouts/${l.id}`, body(l, change));
    expect((await put({ widthMm: 10 })).statusCode).toBe(400);
    expect((await put({ heightMm: 500 })).statusCode).toBe(400);
    expect((await put({ offsetXMm: 25 })).statusCode).toBe(400);
    expect((await put({ font: 'Comic Sans MS' })).statusCode).toBe(400);
    expect((await put({ front: l.front.filter((f) => f.key !== 'figures') })).statusCode).toBe(400);
    expect((await put({ front: l.front.map((f) => ({ ...f, fontPt: 40 })) })).statusCode).toBe(400);
    expect((await put({ back: [...l.back, l.back[0]] })).statusCode).toBe(400);
    expect((await call(a, 'POST', '/api/layouts', { name: '' })).statusCode).toBe(400);
  });

  it('hands the default to another layout when the default is deleted', async () => {
    const [first]: Layout[] = (await call(a, 'GET', '/api/layouts')).json();
    expect(first.isDefault).toBe(true);
    const second = await create(a, 'SBI');
    expect((await call(a, 'DELETE', `/api/layouts/${first.id}`)).statusCode).toBe(204);
    expect((await fetchOne(a, second.id)).isDefault).toBe(true);
    expect((await call(a, 'GET', `/api/layouts/${first.id}`)).statusCode).toBe(404);
  });

  it('needs a login', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/layouts' })).statusCode).toBe(401);
  });
});

describe('cheque pictures', () => {
  it('stores a PNG and gives the same bytes back', async () => {
    const l = await create(a);
    expect((await upload(a, l.id, 'front', 'cheque.png', 'image/png', PNG_1X1)).statusCode).toBe(204);
    const res = await call(a, 'GET', `/api/layouts/${l.id}/image/front`);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(res.rawPayload.equals(PNG_1X1)).toBe(true);
    const saved = await fetchOne(a, l.id);
    expect(saved.hasFrontImage).toBe(true);
    expect(saved.hasBackImage).toBe(false);
  });

  it('stores a JPEG for the back side', async () => {
    const l = await create(a);
    expect((await upload(a, l.id, 'back', 'back.jpg', 'image/jpeg', JPEG_TINY)).statusCode).toBe(204);
    expect((await call(a, 'GET', `/api/layouts/${l.id}/image/back`)).headers['content-type']).toBe('image/jpeg');
    expect((await fetchOne(a, l.id)).hasBackImage).toBe(true);
  });

  it('goes by the content, not the file name', async () => {
    const l = await create(a);
    const res = await upload(a, l.id, 'front', 'cheque.png', 'image/png', Buffer.from('this is plain text'));
    expect(res.statusCode).toBe(415);
    expect(res.json().error.code).toBe('not_an_image');
    expect(uploadedFiles()).toEqual([]);
  });

  it('refuses a picture over 10 MB', async () => {
    const l = await create(a);
    const big = Buffer.concat([PNG_1X1, Buffer.alloc(10 * 1024 * 1024 + 1)]);
    expect((await upload(a, l.id, 'front', 'big.png', 'image/png', big)).statusCode).toBe(413);
    expect(uploadedFiles()).toEqual([]);
  });

  it('knows only a front and a back', async () => {
    const l = await create(a);
    expect((await upload(a, l.id, 'left', 'cheque.png', 'image/png', PNG_1X1)).statusCode).toBe(400);
  });

  it('answers 404 before a picture is uploaded', async () => {
    const l = await create(a);
    expect((await call(a, 'GET', `/api/layouts/${l.id}/image/back`)).statusCode).toBe(404);
  });

  it('never uses the uploaded file name on disk', async () => {
    const l = await create(a);
    await upload(a, l.id, 'front', '..\\..\\evil.png', 'image/png', PNG_1X1);
    const files = uploadedFiles();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{32}\.png$/);
  });

  it('removes the old file when a picture is replaced or its layout deleted', async () => {
    const l = await create(a);
    await upload(a, l.id, 'front', 'one.png', 'image/png', PNG_1X1);
    await upload(a, l.id, 'front', 'two.jpg', 'image/jpeg', JPEG_TINY);
    expect(uploadedFiles()).toHaveLength(1);
    await call(a, 'DELETE', `/api/layouts/${l.id}`);
    expect(uploadedFiles()).toEqual([]);
  });
});

describe('another account', () => {
  it('cannot see or change a layout it does not own', async () => {
    const l = await create(a);
    await upload(a, l.id, 'front', 'cheque.png', 'image/png', PNG_1X1);
    const b = await registerAndLogin(app, 'second');
    expect((await call(b, 'GET', `/api/layouts/${l.id}`)).statusCode).toBe(404);
    expect((await call(b, 'PUT', `/api/layouts/${l.id}`, body(l))).statusCode).toBe(404);
    expect((await call(b, 'POST', `/api/layouts/${l.id}/default`)).statusCode).toBe(404);
    expect((await call(b, 'DELETE', `/api/layouts/${l.id}`)).statusCode).toBe(404);
    expect((await call(b, 'GET', `/api/layouts/${l.id}/image/front`)).statusCode).toBe(404);
    expect((await upload(b, l.id, 'front', 'x.png', 'image/png', PNG_1X1)).statusCode).toBe(404);
    const theirs: Layout[] = (await call(b, 'GET', '/api/layouts')).json();
    expect(theirs.map((x) => x.name)).toEqual([STANDARD_LAYOUT_NAME]); // only their own ready-made layout
    expect(theirs.map((x) => x.id)).not.toContain(l.id);
    expect((await fetchOne(a, l.id)).name).toBe('HDFC');
  });
});

describe('review findings', () => {
  it('refuses an encoded API address without a login', async () => {
    await create(a);
    expect((await app.inject({ method: 'GET', url: '/%61pi/layouts' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/l%61youts' })).statusCode).toBe(401);
    const res = await app.inject({ method: 'POST', url: '/%61pi/layouts', headers: { cookie: a.cookie }, payload: { name: 'X' } });
    expect(res.statusCode).toBe(403);
    expect((await call(a, 'GET', '/api/layouts')).json()).toHaveLength(2); // the ready-made layout and the one created above
  });
});
