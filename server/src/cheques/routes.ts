import { isValidIsoDate, type ChequeInput } from '@chequeleaf/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { inTransaction } from '../db.js';
import { HttpError, idParam, parseBody, parseQuery } from '../http.js';
import { assertOwnLayout, chequeInputSchema, insertCheque, toCheque, upsertParty, type ChequeRow } from './schema.js';

const PAGE_SIZE = 50;
const isoDate = z.string().refine(isValidIsoDate, { message: 'is not a valid date' });
const listQuery = z.object({
  q: z.string().trim().max(120).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  status: z.enum(['not_printed', 'printed', 'cancelled']).optional(),
  importId: z.coerce.number().int().positive().optional(),
  page: z.coerce.number().int().min(1).optional(),
});
const printedBody = z.object({ ids: z.array(z.number().int().positive()).min(1).max(500) });

/** Makes %, _ and \ in a search ordinary characters. */
const likeText = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export function registerChequeRoutes(app: FastifyInstance): void {
  const { db } = app;

  const own = (request: FastifyRequest): ChequeRow => {
    const row = db.prepare('SELECT * FROM cheques WHERE id = ? AND account_id = ?')
      .get(idParam(request), request.accountId) as ChequeRow | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Cheque not found');
    return row;
  };
  const byId = (id: number) => db.prepare('SELECT * FROM cheques WHERE id = ?').get(id) as ChequeRow;
  const isDuplicate = (accountId: number, chequeNo: string, exceptId: number) =>
    chequeNo !== '' && db.prepare('SELECT 1 FROM cheques WHERE account_id = ? AND cheque_no = ? AND id <> ? LIMIT 1')
      .get(accountId, chequeNo, exceptId) !== undefined;

  // A layout that cheques still point to must stay.
  app.layoutDeleteChecks.push((layoutId, accountId) => {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM cheques WHERE layout_id = ? AND account_id = ?')
      .get(layoutId, accountId) as { n: number };
    if (n > 0) {
      throw new HttpError(409, 'layout_in_use',
        `This layout is used by ${n} cheque${n === 1 ? '' : 's'}. Move them to another layout before deleting it.`);
    }
  });

  app.get('/api/cheques', async (request) => {
    const query = parseQuery(listQuery, request);
    const where = ['account_id = ?'];
    const args: (string | number)[] = [request.accountId];
    if (query.q) {
      where.push(`(party_name LIKE ? ESCAPE '\\' OR cheque_no LIKE ? ESCAPE '\\')`);
      args.push(likeText(query.q), likeText(query.q));
    }
    if (query.from) { where.push('date >= ?'); args.push(query.from); }
    if (query.to) { where.push('date <= ?'); args.push(query.to); }
    if (query.status) { where.push('status = ?'); args.push(query.status); }
    if (query.importId) { where.push('import_id = ?'); args.push(query.importId); }
    const clause = where.join(' AND ');
    const { n } = db.prepare(`SELECT COUNT(*) AS n FROM cheques WHERE ${clause}`).get(...args) as { n: number };
    const rows = db.prepare(`SELECT * FROM cheques WHERE ${clause} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`)
      .all(...args, PAGE_SIZE, ((query.page ?? 1) - 1) * PAGE_SIZE) as ChequeRow[];
    return { items: rows.map(toCheque), total: n };
  });

  app.get('/api/cheques/purposes', async (request) => {
    const rows = db.prepare(
      `SELECT purpose FROM cheques WHERE account_id = ? AND purpose <> ''
       GROUP BY purpose ORDER BY MAX(id) DESC LIMIT 20`,
    ).all(request.accountId) as { purpose: string }[];
    return rows.map((r) => r.purpose);
  });

  app.get('/api/cheques/:id', async (request) => toCheque(own(request)));

  app.post('/api/cheques', async (request, reply) => {
    const input: ChequeInput = parseBody(chequeInputSchema, request);
    const cheque = inTransaction(db, () => insertCheque(db, request.accountId, input, null, app.now()));
    return reply.code(201).send({ cheque, duplicateChequeNo: isDuplicate(request.accountId, cheque.chequeNo, cheque.id) });
  });

  app.put('/api/cheques/:id', async (request) => {
    const row = own(request);
    const input: ChequeInput = parseBody(chequeInputSchema, request);
    inTransaction(db, () => {
      assertOwnLayout(db, request.accountId, input.layoutId);
      const partyId = upsertParty(db, request.accountId, input);
      db.prepare(
        `UPDATE cheques SET party_id = ?, date = ?, party_name = ?, amount_paise = ?, cheque_no = ?, crossing = ?, purpose = ?,
           is_rtgs = ?, bill_no = ?, beneficiary = ?, layout_id = ? WHERE id = ?`,
      ).run(partyId, input.date, input.partyName, input.amountPaise, input.chequeNo, input.crossing, input.purpose,
        input.isRtgs ? 1 : 0, input.billNo, JSON.stringify(input.beneficiary), input.layoutId, row.id);
    });
    return { cheque: toCheque(byId(row.id)), duplicateChequeNo: isDuplicate(request.accountId, input.chequeNo, row.id) };
  });

  app.delete('/api/cheques/:id', async (request, reply) => {
    const row = own(request);
    // Once a leaf has been printed the entry stays as a record. It can be cancelled instead.
    if (row.printed_at !== null || row.status.trim().toLowerCase() === 'printed') {
      throw new HttpError(409, 'printed', 'A printed cheque cannot be deleted. Cancel it instead.');
    }
    db.prepare('DELETE FROM cheques WHERE id = ?').run(row.id);
    return reply.code(204).send();
  });

  app.post('/api/cheques/:id/cancel', async (request) => {
    const row = own(request);
    db.prepare(`UPDATE cheques SET status = 'cancelled' WHERE id = ?`).run(row.id);
    return toCheque(byId(row.id));
  });

  app.post('/api/cheques/printed', async (request) => {
    const { ids } = parseBody(printedBody, request);
    const rows = ids.map((id) =>
      db.prepare('SELECT * FROM cheques WHERE id = ? AND account_id = ?').get(id, request.accountId) as ChequeRow | undefined);
    if (rows.some((r) => !r)) throw new HttpError(404, 'not_found', 'Cheque not found');
    if (rows.some((r) => r!.status === 'cancelled')) {
      throw new HttpError(409, 'cancelled', 'A cancelled cheque cannot be marked as printed');
    }
    const at = new Date(app.now()).toISOString();
    inTransaction(db, () => {
      for (const id of ids) db.prepare(`UPDATE cheques SET status = 'printed', printed_at = ? WHERE id = ?`).run(at, id);
    });
    return ids.map((id) => toCheque(byId(id)));
  });
}
