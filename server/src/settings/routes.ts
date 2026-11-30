import { defaultSettings, type Settings } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { parseBody } from '../http.js';

const mark = z.string().max(5);
const settingsBody = z.object({
  businessName: z.string().trim().min(1).max(80),
  payeeStart: mark,
  payeeEnd: mark,
  figuresStart: mark,
  figuresEnd: mark,
  wordsStart: mark,
  wordsEnd: mark,
  textCase: z.enum(['normal', 'upper']),
  selfText: z.string().trim().min(1).max(60),
});

export function readSettings(db: DatabaseSync, accountId: number): Settings {
  const row = db.prepare('SELECT business_name, settings FROM accounts WHERE id = ?').get(accountId) as {
    business_name: string;
    settings: string;
  };
  // Defaults fill in anything an older database does not have yet.
  return { ...defaultSettings(row.business_name), ...JSON.parse(row.settings), businessName: row.business_name };
}

export function registerSettingsRoutes(app: FastifyInstance): void {
  const { db } = app;

  app.get('/api/settings', async (request) => readSettings(db, request.accountId));

  app.put('/api/settings', async (request) => {
    const body: Settings = parseBody(settingsBody, request);
    db.prepare('UPDATE accounts SET business_name = ?, settings = ? WHERE id = ?')
      .run(body.businessName, JSON.stringify(body), request.accountId);
    return readSettings(db, request.accountId);
  });
}
