import type { DatabaseSync } from 'node:sqlite';
import { STANDARD_HEIGHT_MM, STANDARD_LAYOUT_NAME, STANDARD_WIDTH_MM, defaultFields } from '@chequeleaf/shared';

/**
 * Adds the ready-made standard cheque layout to an account. It becomes the default when the account has no other layout.
 * The owner can rename it, move its fields, add a picture, or delete it like any layout of their own.
 */
export function insertStandardLayout(db: DatabaseSync, accountId: number, now: number): void {
  const fields = defaultFields(STANDARD_WIDTH_MM, STANDARD_HEIGHT_MM);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM layouts WHERE account_id = ?').get(accountId) as { n: number };
  db.prepare(
    `INSERT INTO layouts (account_id, name, is_default, width_mm, height_mm, font, offset_x_mm, offset_y_mm, front, back, created_at)
     VALUES (?, ?, ?, ?, ?, 'Arial', 0, 0, ?, ?, ?)`,
  ).run(accountId, STANDARD_LAYOUT_NAME, n === 0 ? 1 : 0, STANDARD_WIDTH_MM, STANDARD_HEIGHT_MM,
    JSON.stringify(fields.front), JSON.stringify(fields.back), now);
}

/** Gives the standard layout to every account that has no layout at all. */
export function seedStandardLayouts(db: DatabaseSync, now: number): void {
  const accounts = db.prepare(
    'SELECT id FROM accounts WHERE NOT EXISTS (SELECT 1 FROM layouts WHERE layouts.account_id = accounts.id)',
  ).all() as { id: number }[];
  for (const account of accounts) insertStandardLayout(db, account.id, now);
}
