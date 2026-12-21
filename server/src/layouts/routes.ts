import {
  DESIGN_KEYS, FONTS, READY_LAYOUTS, defaultFields, readyLayoutFields, upgradeFrontFields, type FieldBox, type Layout,
} from '@chequeleaf/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { inTransaction } from '../db.js';
import { HttpError, idParam, parseBody } from '../http.js';
import { MAX_IMAGE_BYTES, readImage, removeImage, saveImage, sniffImage } from './images.js';

const FRONT_KEYS = defaultFields(202, 92).front.map((f) => f.key);
const BACK_KEYS = defaultFields(202, 92).back.map((f) => f.key);

const fieldBox = z.object({
  key: z.string(),
  xMm: z.number().min(0).max(400),
  yMm: z.number().min(0).max(300),
  wMm: z.number().min(1).max(400),
  hMm: z.number().min(1).max(300),
  fontPt: z.number().min(6).max(36),
  bold: z.boolean(),
  align: z.enum(['left', 'center', 'right']),
  enabled: z.boolean(),
  rotationDeg: z.number().min(-90).max(90),
});

/** A side must hold each of its fields exactly once. */
const side = (keys: string[]) =>
  z.array(fieldBox).refine(
    (list) => list.length === keys.length && keys.every((k) => list.filter((f) => f.key === k).length === 1),
    { message: `must contain exactly these fields: ${keys.join(', ')}` },
  );

const createBody = z.object({
  name: z.string().trim().min(1).max(60),
  widthMm: z.number().min(50).max(400).optional(),
  heightMm: z.number().min(30).max(300).optional(),
  /** A ready-made layout to start from, such as one bank's leaf. It brings its own leaf size. */
  template: z.enum(READY_LAYOUTS.map((r) => r.key) as [string, ...string[]]).optional(),
});
const updateBody = z.object({
  name: z.string().trim().min(1).max(60),
  widthMm: z.number().min(50).max(400),
  heightMm: z.number().min(30).max(300),
  font: z.string().refine((f) => FONTS.includes(f), { message: 'is not one of the offered fonts' }),
  offsetXMm: z.number().min(-20).max(20),
  offsetYMm: z.number().min(-20).max(20),
  front: side(FRONT_KEYS),
  back: side(BACK_KEYS),
  /** Left out, the layout keeps the design it has. */
  design: z.enum(DESIGN_KEYS as [string, ...string[]]).optional(),
});

type Row = {
  id: number; name: string; is_default: number; width_mm: number; height_mm: number; font: string;
  offset_x_mm: number; offset_y_mm: number; front: string; back: string; design: string;
  front_image: string | null; back_image: string | null;
};

const toLayout = (r: Row): Layout => ({
  id: r.id,
  name: r.name,
  isDefault: r.is_default === 1,
  widthMm: r.width_mm,
  heightMm: r.height_mm,
  font: r.font,
  offsetXMm: r.offset_x_mm,
  offsetYMm: r.offset_y_mm,
  front: upgradeFrontFields(JSON.parse(r.front) as FieldBox[], r.width_mm, r.height_mm),
  back: JSON.parse(r.back) as FieldBox[],
  design: r.design,
  hasFrontImage: r.front_image !== null,
  hasBackImage: r.back_image !== null,
});

const inOrder = (list: z.infer<typeof fieldBox>[], keys: string[]) => keys.map((k) => list.find((f) => f.key === k)!);

export function registerLayoutRoutes(app: FastifyInstance): void {
  const { db } = app;
  const dataDir = app.config.dataDir;

  /** The account's own layout, or a 404 that does not reveal whether someone else has that id. */
  const own = (request: FastifyRequest): Row => {
    const row = db.prepare('SELECT * FROM layouts WHERE id = ? AND account_id = ?')
      .get(idParam(request), request.accountId) as Row | undefined;
    if (!row) throw new HttpError(404, 'not_found', 'Layout not found');
    return row;
  };
  const sideParam = (request: FastifyRequest): 'front' | 'back' => {
    const value = (request.params as { side: string }).side;
    if (value !== 'front' && value !== 'back') throw new HttpError(400, 'invalid', 'Side must be front or back');
    return value;
  };

  app.get('/api/layouts', async (request) =>
    (db.prepare('SELECT * FROM layouts WHERE account_id = ? ORDER BY id').all(request.accountId) as Row[]).map(toLayout));

  app.post('/api/layouts', async (request, reply) => {
    const body = parseBody(createBody, request);
    const ready = body.template ? readyLayoutFields(body.template) : null;
    const widthMm = ready?.widthMm ?? body.widthMm ?? 202;
    const heightMm = ready?.heightMm ?? body.heightMm ?? 92;
    const fields = ready ?? defaultFields(widthMm, heightMm);
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM layouts WHERE account_id = ?').get(request.accountId) as { n: number };
    const result = db.prepare(
      `INSERT INTO layouts (account_id, name, is_default, width_mm, height_mm, font, offset_x_mm, offset_y_mm, front, back, design, created_at)
       VALUES (?, ?, ?, ?, ?, 'Arial', 0, 0, ?, ?, ?, ?)`,
    ).run(request.accountId, body.name, n === 0 ? 1 : 0, widthMm, heightMm,
      JSON.stringify(fields.front), JSON.stringify(fields.back), body.template ?? 'standard', app.now());
    const row = db.prepare('SELECT * FROM layouts WHERE id = ?').get(Number(result.lastInsertRowid)) as Row;
    return reply.code(201).send(toLayout(row));
  });

  app.get('/api/layouts/:id', async (request) => toLayout(own(request)));

  app.put('/api/layouts/:id', async (request) => {
    const row = own(request);
    const body = parseBody(updateBody, request);
    db.prepare(
      `UPDATE layouts SET name = ?, width_mm = ?, height_mm = ?, font = ?, offset_x_mm = ?, offset_y_mm = ?, front = ?, back = ?,
       design = ? WHERE id = ?`,
    ).run(body.name, body.widthMm, body.heightMm, body.font, body.offsetXMm, body.offsetYMm,
      JSON.stringify(inOrder(body.front, FRONT_KEYS)), JSON.stringify(inOrder(body.back, BACK_KEYS)), body.design ?? row.design,
      row.id);
    return toLayout(db.prepare('SELECT * FROM layouts WHERE id = ?').get(row.id) as Row);
  });

  app.post('/api/layouts/:id/default', async (request) => {
    const row = own(request);
    inTransaction(db, () => {
      db.prepare('UPDATE layouts SET is_default = 0 WHERE account_id = ?').run(request.accountId);
      db.prepare('UPDATE layouts SET is_default = 1 WHERE id = ?').run(row.id);
    });
    return toLayout(db.prepare('SELECT * FROM layouts WHERE id = ?').get(row.id) as Row);
  });

  app.delete('/api/layouts/:id', async (request, reply) => {
    const row = own(request);
    for (const check of app.layoutDeleteChecks) check(row.id, request.accountId);
    inTransaction(db, () => {
      db.prepare('DELETE FROM layouts WHERE id = ?').run(row.id);
      if (row.is_default === 1) {
        // The oldest remaining layout takes over as the default.
        db.prepare(
          'UPDATE layouts SET is_default = 1 WHERE id = (SELECT MIN(id) FROM layouts WHERE account_id = ?)',
        ).run(request.accountId);
      }
    });
    removeImage(dataDir, row.front_image);
    removeImage(dataDir, row.back_image);
    return reply.code(204).send();
  });

  app.put('/api/layouts/:id/image/:side', async (request, reply) => {
    const which = sideParam(request);
    const row = own(request);
    if (!request.isMultipart()) throw new HttpError(400, 'invalid', 'Send the picture as a file upload');
    const file = await request.file({ limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });
    if (!file) throw new HttpError(400, 'invalid', 'No file was sent');
    const content = await file.toBuffer();
    const type = sniffImage(content);
    if (!type) throw new HttpError(415, 'not_an_image', 'Upload a JPEG or PNG picture');
    const column = which === 'front' ? 'front_image' : 'back_image';
    const name = saveImage(dataDir, content, type);
    db.prepare(`UPDATE layouts SET ${column} = ? WHERE id = ?`).run(name, row.id);
    removeImage(dataDir, row[column]);
    return reply.code(204).send();
  });

  app.get('/api/layouts/:id/image/:side', async (request, reply) => {
    const which = sideParam(request);
    const row = own(request);
    const name = which === 'front' ? row.front_image : row.back_image;
    const image = name ? readImage(dataDir, name) : null;
    if (!image) throw new HttpError(404, 'not_found', 'No picture has been uploaded for this side');
    return reply
      .header('content-type', image.type)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .send(image.content);
  });
}
