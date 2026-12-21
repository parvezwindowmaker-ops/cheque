import { MAX_PAISE, MIN_PAISE, isValidIsoDate, type Beneficiary, type Cheque, type ChequeInput } from '@chequeleaf/shared';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { HttpError } from '../http.js';

/** Trims and turns any run of spaces into one, so "HP  Power " is stored as "HP Power". */
const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const text = (max: number) => z.string().transform(tidy).pipe(z.string().max(max));

export const beneficiarySchema = z.object({
  name: text(120),
  accountNo: text(40),
  accountType: z.enum(['', 'Saving', 'Current', 'OD', 'CC', 'Loan']),
  bankName: text(120),
  ifsc: text(20),
  mobile: text(20),
});

export const chequeInputSchema = z.object({
  date: z.string().refine(isValidIsoDate, { message: 'is not a valid date' }),
  partyName: z.string().transform(tidy).pipe(z.string().min(1, 'is required').max(120)),
  amountPaise: z.number().int().min(MIN_PAISE, 'must be at least ₹1').max(MAX_PAISE, 'is above the limit'),
  chequeNo: z.string().regex(/^(\d{6})?$/, 'must be six digits'),
  crossing: z.enum(['ac_payee', 'none']),
  purpose: text(120),
  isRtgs: z.boolean(),
  billNo: text(120),
  beneficiary: beneficiarySchema,
  layoutId: z.number().int().positive().nullable(),
});

export type ChequeRow = {
  id: number; date: string; party_name: string; amount_paise: number; cheque_no: string; crossing: string;
  purpose: string; is_rtgs: number; bill_no: string; beneficiary: string; layout_id: number | null;
  status: string; printed_at: string | null; import_id: number | null;
};

const normalizeStatus = (r: ChequeRow): Cheque['status'] => {
  const s = r.status.trim().toLowerCase();
  if (s === 'cancelled') return 'cancelled';
  if (s === 'printed' || (r.printed_at !== null && r.printed_at.trim() !== '')) return 'printed';
  return 'not_printed';
};

export const toCheque = (r: ChequeRow): Cheque => ({
  id: r.id,
  date: r.date,
  partyName: r.party_name,
  amountPaise: r.amount_paise,
  chequeNo: r.cheque_no,
  crossing: r.crossing as Cheque['crossing'],
  purpose: r.purpose,
  isRtgs: r.is_rtgs === 1,
  billNo: r.bill_no,
  beneficiary: JSON.parse(r.beneficiary) as Beneficiary,
  layoutId: r.layout_id,
  status: normalizeStatus(r),
  printedAt: r.printed_at,
  importId: r.import_id,
});

/** Two spellings that differ only in case or spacing are the same party. */
export const partyKey = (name: string) => tidy(name).toLowerCase();

const hasDetails = (b: Beneficiary) => Object.values(b).some((v) => v !== '');

/** Finds the party by name or creates it, and keeps beneficiary details given on an RTGS/NEFT cheque. */
export function upsertParty(db: DatabaseSync, accountId: number, input: ChequeInput): number {
  const key = partyKey(input.partyName);
  const existing = db.prepare('SELECT id FROM parties WHERE account_id = ? AND name_key = ?').get(accountId, key) as
    | { id: number }
    | undefined;
  const keep = input.isRtgs && hasDetails(input.beneficiary);
  if (existing) {
    if (keep) db.prepare('UPDATE parties SET beneficiary = ? WHERE id = ?').run(JSON.stringify(input.beneficiary), existing.id);
    return existing.id;
  }
  const empty: Beneficiary = { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' };
  const result = db.prepare('INSERT INTO parties (account_id, name, name_key, beneficiary) VALUES (?, ?, ?, ?)')
    .run(accountId, input.partyName, key, JSON.stringify(keep ? input.beneficiary : empty));
  return Number(result.lastInsertRowid);
}

export function assertOwnLayout(db: DatabaseSync, accountId: number, layoutId: number | null): void {
  if (layoutId === null) return;
  const row = db.prepare('SELECT id FROM layouts WHERE id = ? AND account_id = ?').get(layoutId, accountId);
  if (!row) throw new HttpError(400, 'bad_layout', 'That cheque layout does not exist');
}

/**
 * Adds one cheque to the register. `importId` is the list upload it came from, or null when typed in.
 * `now` is the app's clock, in milliseconds.
 */
export function insertCheque(
  db: DatabaseSync, accountId: number, input: ChequeInput, importId: number | null, now: number,
): Cheque {
  assertOwnLayout(db, accountId, input.layoutId);
  const partyId = upsertParty(db, accountId, input);
  const result = db.prepare(
    `INSERT INTO cheques (account_id, party_id, date, party_name, amount_paise, cheque_no, crossing, purpose, is_rtgs,
       bill_no, beneficiary, layout_id, status, printed_at, import_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_printed', NULL, ?, ?)`,
  ).run(accountId, partyId, input.date, input.partyName, input.amountPaise, input.chequeNo, input.crossing, input.purpose,
    input.isRtgs ? 1 : 0, input.billNo, JSON.stringify(input.beneficiary), input.layoutId, importId, now);
  return toCheque(db.prepare('SELECT * FROM cheques WHERE id = ?').get(Number(result.lastInsertRowid)) as ChequeRow);
}
