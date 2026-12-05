import type { ImportSummary } from '@chequeleaf/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assertOwnLayout, chequeInputSchema, insertCheque } from '../cheques/schema.js';
import { inTransaction } from '../db.js';
import { HttpError, idParam, parseBody } from '../http.js';
import { ListFileError, MAX_LIST_BYTES, MAX_LIST_ROWS, SAMPLE_CSV, parseListFile } from './parse.js';

const confirmBody = z.object({
  fileName: z.string().trim().min(1).max(200),
  layoutId: z.number().int().positive().nullable(),
  rows: z.array(chequeInputSchema).min(1, 'There are no rows to add').max(MAX_LIST_ROWS),
});

const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** Keeps only the file's own name, without any folder the browser may have sent. */
const baseName = (name: string) => name.split(/[\\/]/).pop()!.slice(0, 120) || 'list';

export function registerImportRoutes(app: FastifyInstance): void {
  const { db } = app;

  app.get('/api/imports/sample.csv', async (_request, reply) =>
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="chequeleaf-sample-list.csv"')
      .send(SAMPLE_CSV));

  // Reads the file and reports what it holds. Nothing is stored, and the file itself is not kept.
  app.post('/api/imports/preview', async (request) => {
    if (!request.isMultipart()) throw new HttpError(400, 'invalid', 'Send the list as a file upload');
    const file = await request.file({ limits: { fileSize: MAX_LIST_BYTES, files: 1 } });
    if (!file) throw new HttpError(400, 'invalid', 'No file was sent');
    const content = await file.toBuffer();
    try {
      return await parseListFile(content, baseName(file.filename), isoDay(app.now()));
    } catch (err) {
      if (err instanceof ListFileError) {
        throw new HttpError(err.code === 'unsupported_type' ? 415 : 400, err.code, err.message);
      }
      throw err;
    }
  });

  // The rows come back from the check screen, so every one is checked again before anything is saved.
  app.post('/api/imports', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    const body = parseBody(confirmBody, request);
    assertOwnLayout(db, request.accountId, body.layoutId);
    const importId = inTransaction(db, () => {
      const result = db.prepare('INSERT INTO imports (account_id, file_name, created_at, row_count) VALUES (?, ?, ?, ?)')
        .run(request.accountId, baseName(body.fileName), new Date(app.now()).toISOString(), body.rows.length);
      const id = Number(result.lastInsertRowid);
      for (const row of body.rows) insertCheque(db, request.accountId, { ...row, layoutId: body.layoutId }, id, app.now());
      return id;
    });
    return reply.code(201).send({ importId, added: body.rows.length });
  });

  app.get('/api/imports', async (request): Promise<ImportSummary[]> => {
    const rows = db.prepare(
      `SELECT i.id, i.file_name, i.created_at, i.row_count,
              (SELECT COUNT(*) FROM cheques c
                WHERE c.import_id = i.id AND c.status = 'not_printed' AND c.printed_at IS NULL) AS unprinted
         FROM imports i WHERE i.account_id = ? ORDER BY i.id DESC`,
    ).all(request.accountId) as { id: number; file_name: string; created_at: string; row_count: number; unprinted: number }[];
    return rows.map((r) => ({
      id: r.id, fileName: r.file_name, createdAt: r.created_at, rowCount: r.row_count, unprintedCount: r.unprinted,
    }));
  });

  // Undo for a wrong upload. Cheques already printed, and cheques typed by hand, are never touched.
  app.delete('/api/imports/:id/unprinted', async (request) => {
    const id = idParam(request);
    const own = db.prepare('SELECT id FROM imports WHERE id = ? AND account_id = ?').get(id, request.accountId);
    if (!own) throw new HttpError(404, 'not_found', 'Upload not found');
    const result = db.prepare(
      `DELETE FROM cheques WHERE import_id = ? AND account_id = ? AND status = 'not_printed' AND printed_at IS NULL`,
    ).run(id, request.accountId);
    return { removed: Number(result.changes) };
  });
}
