import {
  isValidIsoDate, parseAmountToPaise,
  type AccountType, type ChequeInput, type ImportError, type ImportPreview, type ImportRow,
} from '@chequeleaf/shared';
import { parse as parseCsv } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { chequeInputSchema } from '../cheques/schema.js';

export const MAX_LIST_BYTES = 5 * 1024 * 1024;
export const MAX_LIST_ROWS = 5000;

export const SAMPLE_HEADINGS =
  'Cheque Date,Name of Party,Amount,Cheque Type,Cheque No.,Purpose of Payment,Beneficiary Name,A/c Type,Beneficiary A/c No.,Mobile No.,Bank Name,IFSC Code,Bill No.';
export const SAMPLE_CSV = `${SAMPLE_HEADINGS}\n05/01/2026,Sample Party Pvt Ltd,125000.00,A/c Payee,123456,Against Bill No. 1,,,,,,,\n`;

export class ListFileError extends Error {
  constructor(public readonly code: 'unsupported_type' | 'missing_columns' | 'too_many_rows', message: string) {
    super(message);
  }
}

type Value = string | number | Date | null;
type Column =
  | 'name' | 'amount' | 'date' | 'chequeNo' | 'crossing' | 'purpose'
  | 'benName' | 'benAccountType' | 'benAccountNo' | 'benMobile' | 'benBank' | 'benIfsc' | 'billNo';

// Headings are compared in lower case with single spaces.
const HEADINGS: Record<Column, string[]> = {
  name: ['name', 'name of party', 'party', 'payee'],
  amount: ['amount'],
  date: ['date', 'cheque date'],
  chequeNo: ['cheque no', 'cheque no.', 'cheque number'],
  crossing: ['cheque type', 'crossing'],
  purpose: ['purpose', 'purpose of payment', 'remarks'],
  benName: ['beneficiary name'],
  benAccountType: ['a/c type', 'account type'],
  benAccountNo: ['beneficiary a/c no.', 'beneficiary a/c no', 'a/c number', 'account number'],
  benMobile: ['mobile', 'mobile no.', 'mobile no'],
  benBank: ['bank name'],
  benIfsc: ['ifsc', 'ifsc code'],
  billNo: ['bill no.', 'bill no', 'bill number'],
};
const ACCOUNT_TYPES: AccountType[] = ['Saving', 'Current', 'OD', 'CC', 'Loan'];

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const pad2 = (n: number) => String(n).padStart(2, '0');

function wholeNumberText(n: number): string {
  return Number.isInteger(n) ? BigInt(n).toString() : String(n);
}

/** What a cell says, as text for showing and for text columns. */
function asText(value: Value): string {
  if (value === null) return '';
  if (value instanceof Date) return `${pad2(value.getUTCDate())}/${pad2(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
  if (typeof value === 'number') return wholeNumberText(value);
  return tidy(value);
}

/** Reduces a spreadsheet cell to plain data. A formula gives its stored result and is never calculated. */
function plain(cell: unknown): Value {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'string' || typeof cell === 'number' || cell instanceof Date) return cell;
  if (typeof cell === 'boolean') return String(cell);
  if (typeof cell === 'object') {
    const o = cell as Record<string, unknown>;
    if ('result' in o) return plain(o['result']);
    if (Array.isArray(o['richText'])) return (o['richText'] as { text?: string }[]).map((p) => p.text ?? '').join('');
    if (typeof o['text'] === 'string') return o['text'];
  }
  return null;
}

async function readXlsx(buf: Buffer): Promise<Value[][]> {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new ListFileError('unsupported_type', 'That file could not be read as an Excel workbook.');
  }
  const sheet = book.worksheets[0];
  if (!sheet) return [];
  if (sheet.rowCount > MAX_LIST_ROWS * 4) {
    throw new ListFileError('too_many_rows', `The list has more than ${MAX_LIST_ROWS} rows. Split it into smaller files.`);
  }
  const columns = Math.min(sheet.columnCount, 100);
  const rows: Value[][] = [];
  for (let r = 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const cells: Value[] = [];
    for (let c = 1; c <= columns; c++) cells.push(plain(row.getCell(c).value));
    rows.push(cells);
  }
  return rows;
}

function readCsv(buf: Buffer): Value[][] {
  try {
    return parseCsv(buf.toString('utf8'), { bom: true, relax_column_count: true, skip_empty_lines: false }) as string[][];
  } catch {
    throw new ListFileError('unsupported_type', 'That file could not be read as CSV.');
  }
}

function findColumns(headings: Value[]): Partial<Record<Column, number>> {
  const names = headings.map((h) => asText(h).toLowerCase());
  const found: Partial<Record<Column, number>> = {};
  for (const column of Object.keys(HEADINGS) as Column[]) {
    const index = names.findIndex((n) => HEADINGS[column].includes(n));
    if (index >= 0) found[column] = index;
  }
  return found;
}

function readDate(value: Value, todayIso: string): string | null {
  if (value === null || value === '') return todayIso;
  if (value instanceof Date) {
    return `${value.getUTCFullYear()}-${pad2(value.getUTCMonth() + 1)}-${pad2(value.getUTCDate())}`;
  }
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return todayIso;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const iso = dmy ? `${dmy[3]}-${pad2(Number(dmy[2]))}-${pad2(Number(dmy[1]))}` : text;
  return isValidIsoDate(iso) ? iso : null;
}

function readChequeNo(value: Value): string | null {
  if (value === null) return '';
  // A spreadsheet stores 004578 as the number 4578, so the zeros are put back.
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 && value <= 999999 ? String(value).padStart(6, '0') : null;
  }
  const text = asText(value);
  return text === '' || /^\d{6}$/.test(text) ? text : null;
}

function readCrossing(value: Value): ChequeInput['crossing'] | null {
  const text = asText(value).toLowerCase();
  if (['', 'a/c payee', 'ac payee', 'account payee', 'yes'].includes(text)) return 'ac_payee';
  if (['no', 'none'].includes(text)) return 'none';
  return null;
}

function readAccountType(value: Value): AccountType | null {
  const text = asText(value).toLowerCase();
  if (text === '') return '';
  return ACCOUNT_TYPES.find((t) => t.toLowerCase() === text) ?? null;
}

function readRow(cells: Value[], columns: Partial<Record<Column, number>>, rowNumber: number, todayIso: string): ImportRow {
  const cell = (c: Column): Value => {
    const index = columns[c];
    return index === undefined ? null : cells[index] ?? null;
  };
  const errors: ImportError[] = [];

  const name = asText(cell('name'));
  if (name === '') errors.push('missing_name');

  const amountCell = cell('amount');
  const amountPaise = amountCell === null || amountCell instanceof Date ? null : parseAmountToPaise(amountCell);
  if (amountPaise === null) errors.push('bad_amount');

  const date = readDate(cell('date'), todayIso);
  if (date === null) errors.push('bad_date');

  const chequeNo = readChequeNo(cell('chequeNo'));
  if (chequeNo === null) errors.push('bad_cheque_no');

  const crossing = readCrossing(cell('crossing'));
  if (crossing === null) errors.push('bad_crossing');

  const accountType = readAccountType(cell('benAccountType'));
  if (accountType === null) errors.push('bad_account_type');

  const raw = { name, amount: asText(amountCell), date: asText(cell('date')), chequeNo: asText(cell('chequeNo')) };
  if (errors.length > 0) return { rowNumber, raw, input: null, errors };

  const beneficiary = {
    name: asText(cell('benName')),
    accountNo: asText(cell('benAccountNo')),
    accountType: accountType!,
    bankName: asText(cell('benBank')),
    ifsc: asText(cell('benIfsc')),
    mobile: asText(cell('benMobile')),
  };
  const billNo = asText(cell('billNo'));
  const input: ChequeInput = {
    date: date!,
    partyName: name,
    amountPaise: amountPaise!,
    chequeNo: chequeNo!,
    crossing: crossing!,
    purpose: asText(cell('purpose')),
    isRtgs: billNo !== '' || Object.values(beneficiary).some((v) => v !== ''),
    billNo,
    beneficiary,
    layoutId: null,
  };
  // The same rules as a typed cheque. What is left to fail here is text longer than the register allows.
  const checked = chequeInputSchema.safeParse(input);
  return checked.success
    ? { rowNumber, raw, input: checked.data, errors: [] }
    : { rowNumber, raw, input: null, errors: ['too_long'] };
}

/** Reads an uploaded `.xlsx` or `.csv` list and says, row by row, what would be added. Saves nothing. */
export async function parseListFile(buf: Buffer, fileName: string, todayIso: string): Promise<ImportPreview> {
  const lower = fileName.toLowerCase();
  let rows: Value[][];
  if (lower.endsWith('.xlsx')) rows = await readXlsx(buf);
  else if (lower.endsWith('.csv')) rows = readCsv(buf);
  else throw new ListFileError('unsupported_type', 'Upload an Excel (.xlsx) or CSV file.');

  const columns = findColumns(rows[0] ?? []);
  if (columns.name === undefined || columns.amount === undefined) {
    throw new ListFileError('missing_columns', 'The file needs a Name column and an Amount column in its first row.');
  }

  const out: ImportRow[] = [];
  for (let n = 1; n < rows.length; n++) {
    if (rows[n].every((v) => v === null || (typeof v === 'string' && v.trim() === ''))) continue; // blank row
    if (out.length === MAX_LIST_ROWS) {
      throw new ListFileError('too_many_rows', `The list has more than ${MAX_LIST_ROWS} rows. Split it into smaller files.`);
    }
    out.push(readRow(rows[n], columns, n + 1, todayIso));
  }
  const validCount = out.filter((r) => r.input !== null).length;
  return { fileName, rows: out, validCount, errorCount: out.length - validCount };
}
