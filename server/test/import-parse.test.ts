import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { ListFileError, SAMPLE_CSV, SAMPLE_HEADINGS, parseListFile } from '../src/imports/parse.js';

const TODAY = '2026-11-30';

type Cell = string | number | Date | null | { formula: string; result: number };
async function xlsx(rows: Cell[][]): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Cheques');
  rows.forEach((r) => sheet.addRow(r));
  return Buffer.from(await book.xlsx.writeBuffer());
}
const csv = (text: string) => Buffer.from(text, 'utf8');
const fromXlsx = async (rows: Cell[][]) => parseListFile(await xlsx(rows), 'list.xlsx', TODAY);
const fromCsv = (text: string) => parseListFile(csv(text), 'list.csv', TODAY);
const codeOf = async (work: Promise<unknown>) => {
  try {
    await work;
    return 'no error';
  } catch (err) {
    return err instanceof ListFileError ? err.code : `other: ${String(err)}`;
  }
};

describe('reading a list', () => {
  it('reads the sample file', async () => {
    const preview = await fromCsv(SAMPLE_CSV);
    expect(SAMPLE_CSV.split('\n')[0].trim()).toBe(SAMPLE_HEADINGS);
    expect(preview.rows).toHaveLength(1);
    expect(preview.rows[0].errors).toEqual([]);
    expect(preview.rows[0].input?.partyName).toBe('Sample Party Pvt Ltd');
    expect(preview.rows[0].input?.chequeNo).toBe('123456');
    expect(preview).toMatchObject({ fileName: 'list.csv', validCount: 1, errorCount: 0 });
  });

  it('needs only a name and an amount, and fills in the rest', async () => {
    const preview = await fromXlsx([['Name', 'Amount'], ['HP Power Pvt Ltd.', 1054908]]);
    expect(preview.rows[0].input).toMatchObject({
      partyName: 'HP Power Pvt Ltd.', amountPaise: 105490800, date: TODAY, crossing: 'ac_payee', chequeNo: '',
      purpose: '', isRtgs: false, layoutId: null,
    });
    expect(preview.rows[0].rowNumber).toBe(2);
  });

  it('matches headings whatever their case and spacing', async () => {
    const preview = await fromXlsx([[' name of  PARTY ', 'AMOUNT', 'cheque date'], ['Manoj Singh', 45000, '05/02/2026']]);
    expect(preview.rows[0].input).toMatchObject({ partyName: 'Manoj Singh', amountPaise: 4500000, date: '2026-02-05' });
  });

  it('reads a spreadsheet date cell', async () => {
    const preview = await fromXlsx([['Name', 'Amount', 'Date'], ['X', 500, new Date(Date.UTC(2026, 0, 5))]]);
    expect(preview.rows[0].input?.date).toBe('2026-01-05');
  });

  it('reads a typed date as day, month, year', async () => {
    const preview = await fromCsv('Name,Amount,Date\nA,500,05/01/2026\nB,500,5-1-2026\nC,500,2026-01-05\n');
    expect(preview.rows.map((r) => r.input?.date)).toEqual(['2026-01-05', '2026-01-05', '2026-01-05']);
  });

  it('reports a date that does not exist', async () => {
    const preview = await fromCsv('Name,Amount,Date\nA,500,31/02/2026\n');
    expect(preview.rows[0].errors).toEqual(['bad_date']);
    expect(preview.rows[0].input).toBeNull();
    expect(preview.rows[0].raw.date).toBe('31/02/2026');
  });

  it('reads amounts typed with a rupee sign and commas, and reports the rest', async () => {
    const preview = await fromCsv('Name,Amount\nA,"₹ 10,54,908.00"\nB,ten\nC,0.50\n');
    expect(preview.rows[0].input?.amountPaise).toBe(105490800);
    expect(preview.rows[1].errors).toEqual(['bad_amount']);
    expect(preview.rows[2].errors).toEqual(['bad_amount']);
    expect(preview).toMatchObject({ validCount: 1, errorCount: 2 });
  });

  it('reports a missing name, and every problem in a row', async () => {
    const preview = await fromCsv('Name,Amount\n,500\n,ten\n');
    expect(preview.rows[0].errors).toEqual(['missing_name']);
    expect(preview.rows[1].errors).toEqual(['missing_name', 'bad_amount']);
  });

  it('understands the cheque type column', async () => {
    const preview = await fromCsv('Name,Amount,Cheque Type\nA,500,No\nB,500,A/c Payee\nC,500,\nD,500,maybe\n');
    expect(preview.rows.slice(0, 3).map((r) => r.input?.crossing)).toEqual(['none', 'ac_payee', 'ac_payee']);
    expect(preview.rows[3].errors).toEqual(['bad_crossing']);
  });

  it('wants six digits for a cheque number, restoring zeros a spreadsheet dropped', async () => {
    const preview = await fromXlsx([['Name', 'Amount', 'Cheque No.'], ['A', 500, '12345'], ['B', 500, 124578], ['C', 500, 4578]]);
    expect(preview.rows[0].errors).toEqual(['bad_cheque_no']);
    expect(preview.rows[1].input?.chequeNo).toBe('124578');
    expect(preview.rows[2].input?.chequeNo).toBe('004578');
  });

  it('treats a row with beneficiary details as an RTGS/NEFT cheque', async () => {
    const preview = await fromCsv('Name,Amount,IFSC Code,A/c Type,Bill No.\nA,500,HDFC0001234,current,B-12\nB,500,,Gold,\nC,500,,,\n');
    expect(preview.rows[0].input).toMatchObject({ isRtgs: true, billNo: 'B-12' });
    expect(preview.rows[0].input?.beneficiary).toMatchObject({ ifsc: 'HDFC0001234', accountType: 'Current' });
    expect(preview.rows[1].errors).toEqual(['bad_account_type']);
    expect(preview.rows[2].input?.isRtgs).toBe(false);
  });

  it('skips blank rows without comment', async () => {
    const rows: Cell[][] = [['Name', 'Amount'], ['A', 500], [null, null], ['B', 600]];
    for (let n = 0; n < 16; n++) rows.push(['', null]);
    const preview = await fromXlsx(rows);
    expect(preview.rows.map((r) => r.rowNumber)).toEqual([2, 4]);
    const fromText = await fromCsv('Name,Amount\nA,500\n,\n\nB,600\n,,\n');
    expect(fromText.rows.map((r) => r.input?.partyName)).toEqual(['A', 'B']);
  });

  it('reads a CSV that starts with a byte-order mark', async () => {
    const preview = await fromCsv('﻿Name,Amount\nA,500\n');
    expect(preview.rows[0].input?.partyName).toBe('A');
  });

  it('takes the stored result of a formula and never runs it', async () => {
    const preview = await fromXlsx([['Name', 'Amount'], ['A', { formula: 'A1*2', result: 500 }]]);
    expect(preview.rows[0].input?.amountPaise).toBe(50000);
  });

  it('ignores columns it does not know', async () => {
    const preview = await fromCsv('Notes,Name,Amount\nhello,A,500\n');
    expect(preview.rows[0].errors).toEqual([]);
    expect(preview.rows[0].input?.partyName).toBe('A');
  });

  it('reports text that is too long for the register', async () => {
    const preview = await fromCsv(`Name,Amount\n${'A'.repeat(121)},500\n`);
    expect(preview.rows[0].errors).toEqual(['too_long']);
  });
});

describe('files that cannot be used', () => {
  it('needs a name column and an amount column', async () => {
    expect(await codeOf(fromCsv('Amount\n500\n'))).toBe('missing_columns');
    expect(await codeOf(fromCsv('Name\nA\n'))).toBe('missing_columns');
    expect(await codeOf(fromCsv(''))).toBe('missing_columns');
  });

  it('stops at 5,000 rows', async () => {
    const lines = ['Name,Amount'];
    for (let n = 0; n < 5001; n++) lines.push(`Party ${n},500`);
    expect(await codeOf(fromCsv(lines.join('\n')))).toBe('too_many_rows');
    lines.pop();
    expect((await fromCsv(lines.join('\n'))).rows).toHaveLength(5000);
  });

  it('accepts only .xlsx and .csv', async () => {
    for (const name of ['list.xls', 'list.xlsm', 'list.txt', 'list']) {
      expect(await codeOf(parseListFile(csv('Name,Amount\nA,500\n'), name, TODAY))).toBe('unsupported_type');
    }
  });

  it('rejects a file that is called .xlsx but is not a spreadsheet', async () => {
    expect(await codeOf(parseListFile(csv('Name,Amount\nA,500\n'), 'list.xlsx', TODAY))).toBe('unsupported_type');
  });
});
