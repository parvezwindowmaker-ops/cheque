import { isValidIsoDate } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { parseQuery } from '../http.js';
import { buildPrintedChequesWorkbook } from './export.js';

const isoDate = z.string().refine(isValidIsoDate, { message: 'is not a valid date' });
const partyQuery = z.object({ from: isoDate.optional(), to: isoDate.optional() });
const exportQuery = z.object({
  from: isoDate.optional(),
  to: isoDate.optional(),
  q: z.string().trim().max(120).optional(),
  importId: z.coerce.number().int().positive().optional(),
});
const monthQuery = z.object({
  month: z.coerce.number().int().min(1).max(12),
  year: z.coerce.number().int().min(2000).max(2100),
});

/** Totals for the reports screen. Cancelled cheques count for nothing. */
export function registerReportRoutes(app: FastifyInstance): void {
  const { db } = app;

  app.get('/api/reports/by-party', async (request) => {
    const { from, to } = parseQuery(partyQuery, request);
    const where = [`c.account_id = ?`, `c.status <> 'cancelled'`];
    const args: (string | number)[] = [request.accountId];
    if (from) { where.push('c.date >= ?'); args.push(from); }
    if (to) { where.push('c.date <= ?'); args.push(to); }
    const rows = db.prepare(
      `SELECT p.name AS partyName, SUM(c.amount_paise) AS totalPaise, COUNT(*) AS count
         FROM cheques c JOIN parties p ON p.id = c.party_id
        WHERE ${where.join(' AND ')}
        GROUP BY p.id ORDER BY totalPaise DESC, p.name`,
    ).all(...args) as { partyName: string; totalPaise: number; count: number }[];
    return {
      rows,
      totalPaise: rows.reduce((sum, r) => sum + r.totalPaise, 0),
      count: rows.reduce((sum, r) => sum + r.count, 0),
    };
  });

  app.get('/api/reports/by-month', async (request) => {
    const { month, year } = parseQuery(monthQuery, request);
    // Twelve months as 'YYYY-MM', starting at the chosen one and running into the next year if need be.
    const months = Array.from({ length: 12 }, (_, n) => {
      const index = month - 1 + n;
      return `${year + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
    });
    const found = db.prepare(
      `SELECT substr(date, 1, 7) AS month, SUM(amount_paise) AS totalPaise
         FROM cheques
        WHERE account_id = ? AND status <> 'cancelled' AND substr(date, 1, 7) BETWEEN ? AND ?
        GROUP BY substr(date, 1, 7)`,
    ).all(request.accountId, months[0], months[11]) as { month: string; totalPaise: number }[];
    const totals = new Map(found.map((r) => [r.month, r.totalPaise]));
    const result = months.map((m) => ({ month: m, totalPaise: totals.get(m) ?? 0 }));
    return { months: result, totalPaise: result.reduce((sum, r) => sum + r.totalPaise, 0) };
  });

  app.get('/api/reports/printed-cheques.xlsx', async (request, reply) => {
    const filter = parseQuery(exportQuery, request);
    const d = new Date(app.now());
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const file = await buildPrintedChequesWorkbook(db, request.accountId, filter);
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="chequeleaf-printed-parties-${stamp}.xlsx"`)
      .header('cache-control', 'private, no-store')
      .send(file);
  });
}
