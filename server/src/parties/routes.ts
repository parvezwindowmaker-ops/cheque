import type { Beneficiary, Party } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { beneficiarySchema } from '../cheques/schema.js';
import { HttpError, idParam, parseBody, parseQuery } from '../http.js';

const listQuery = z.object({ q: z.string().trim().max(120).optional() });
const updateBody = z.object({ beneficiary: beneficiarySchema });

type Row = { id: number; name: string; beneficiary: string };
const toParty = (r: Row): Party => ({ id: r.id, name: r.name, beneficiary: JSON.parse(r.beneficiary) as Beneficiary });

export function registerPartyRoutes(app: FastifyInstance): void {
  const { db } = app;

  app.get('/api/parties', async (request) => {
    const { q } = parseQuery(listQuery, request);
    const like = `%${(q ?? '').toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = db.prepare(
      `SELECT id, name, beneficiary FROM parties WHERE account_id = ? AND name_key LIKE ? ESCAPE '\\' ORDER BY name LIMIT 20`,
    ).all(request.accountId, like) as Row[];
    return rows.map(toParty);
  });

  app.put('/api/parties/:id', async (request) => {
    const id = idParam(request);
    const { beneficiary } = parseBody(updateBody, request);
    const result = db.prepare('UPDATE parties SET beneficiary = ? WHERE id = ? AND account_id = ?')
      .run(JSON.stringify(beneficiary), id, request.accountId);
    if (result.changes === 0) throw new HttpError(404, 'not_found', 'Party not found');
    return toParty(db.prepare('SELECT id, name, beneficiary FROM parties WHERE id = ?').get(id) as Row);
  });
}
