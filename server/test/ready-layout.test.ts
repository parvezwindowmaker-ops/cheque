import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { STANDARD_LAYOUT_NAME, type Layout } from '@chequeleaf/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { PASSWORD, authHeaders, cookieFrom, makeApp, registerAndLogin, type Session } from './helpers.js';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});

describe('the ready-made layout', () => {
  it('gives a new account a standard cheque layout, already the default', async () => {
    const { app, close } = await makeApp();
    cleanups.push(close);
    const s = await registerAndLogin(app, 'owner');

    const list: Layout[] = (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();

    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      name: STANDARD_LAYOUT_NAME, isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial',
      offsetXMm: 0, offsetYMm: 0, design: 'standard', hasFrontImage: false, hasBackImage: false,
    });
    expect(list[0].front.map((f) => f.key)).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
    expect(list[0].back).toHaveLength(7);
  });

  it('gives each account its own copy', async () => {
    const { app, close } = await makeApp();
    cleanups.push(close);
    const a = await registerAndLogin(app, 'owner');
    const b = await registerAndLogin(app, 'other');
    const listOf = async (s: Session): Promise<Layout[]> =>
      (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
    const [mine] = await listOf(a);
    const [theirs] = await listOf(b);
    expect(mine.id).not.toBe(theirs.id);
    expect((await app.inject({ method: 'GET', url: `/api/layouts/${theirs.id}`, headers: authHeaders(a) })).statusCode).toBe(404);
  });

  it('stays deleted once the owner deletes it', async () => {
    const { app, dataDir } = await makeApp();
    const s = await registerAndLogin(app, 'owner');
    const [first]: Layout[] = (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
    expect((await app.inject({ method: 'DELETE', url: `/api/layouts/${first.id}`, headers: authHeaders(s) })).statusCode).toBe(204);
    await app.close();

    // The app is started again on the same data.
    const again = await buildApp({ config: { port: 0, host: '127.0.0.1', dataDir, webDir: null, clientIpHeader: null, https: false } });
    cleanups.push(async () => { await again.close(); rmSync(dataDir, { recursive: true, force: true }); });
    const list: Layout[] = (await again.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
    expect(list).toEqual([]);
  });

  describe('for a database made before ready-made layouts existed', () => {
    async function loginTo(dataDir: string, username: string) {
      const app = await buildApp({ config: { port: 0, host: '127.0.0.1', dataDir, webDir: null, clientIpHeader: null, https: false } });
      cleanups.push(async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true }); });
      const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password: PASSWORD } });
      expect(res.statusCode).toBe(200);
      const s: Session = { cookie: cookieFrom(res.headers['set-cookie']), csrf: res.json().csrfToken };
      const list: Layout[] = (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
      return list;
    }

    /** A data folder as the first release left it: four schema steps, and an account with or without a layout of its own. */
    async function oldAccount(username: string, withLayout: boolean): Promise<string> {
      const { app, dataDir } = await makeApp();
      const s = await registerAndLogin(app, username);
      const [seeded]: Layout[] = (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
      if (withLayout) {
        await app.inject({ method: 'PUT', url: `/api/layouts/${seeded.id}`, headers: authHeaders(s), payload: {
          name: 'My own HDFC', widthMm: seeded.widthMm, heightMm: seeded.heightMm, font: seeded.font,
          offsetXMm: 1.5, offsetYMm: 0, front: seeded.front, back: seeded.back,
        } });
      }
      await app.close();
      // Wind the database back to how the first release left it.
      const db = new DatabaseSync(join(dataDir, 'chequeleaf.db'));
      if (!withLayout) db.exec('DELETE FROM layouts');
      db.exec('DELETE FROM schema_version WHERE version > 4');
      db.exec('ALTER TABLE layouts DROP COLUMN design'); // added by a later step
      db.close();
      return dataDir;
    }

    it('adds the standard layout to an account that has none', async () => {
      const dataDir = await oldAccount('owner', false);
      const list = await loginTo(dataDir, 'owner');
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ name: STANDARD_LAYOUT_NAME, isDefault: true, widthMm: 202, heightMm: 92 });
    });

    it('leaves an account alone that already has a layout', async () => {
      const dataDir = await oldAccount('owner', true);
      const list = await loginTo(dataDir, 'owner');
      expect(list.map((l) => l.name)).toEqual(['My own HDFC']);
      expect(list[0].offsetXMm).toBe(1.5);
      // Every layout made before designs existed started from the standard positions.
      expect(list[0].design).toBe('standard');
    });

    it('combines old dateFirst and dateLast boxes into one eight-cell date strip on upgrade', async () => {
      const { app, dataDir } = await makeApp();
      const s = await registerAndLogin(app, 'owner');
      const [seeded]: Layout[] = (await app.inject({ method: 'GET', url: '/api/layouts', headers: authHeaders(s) })).json();
      await app.close();

      const db = new DatabaseSync(join(dataDir, 'chequeleaf.db'));
      const legacyFront = seeded.front.flatMap((f) => (f.key === 'date'
        ? [
          { ...f, key: 'dateFirst', xMm: 150, yMm: 8, wMm: 5, hMm: 6 },
          { ...f, key: 'dateLast', xMm: 185, yMm: 8, wMm: 5, hMm: 6 },
        ]
        : [f]));
      db.prepare('UPDATE layouts SET front = ? WHERE id = ?').run(JSON.stringify(legacyFront), seeded.id);
      db.exec('DELETE FROM schema_version WHERE version > 7');
      db.close();

      const list = await loginTo(dataDir, 'owner');
      expect(list[0].front.map((f) => f.key)).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
      expect(list[0].front.find((f) => f.key === 'date')).toMatchObject({ xMm: 150, yMm: 8, wMm: 40, hMm: 6 });
    });
  });
});
