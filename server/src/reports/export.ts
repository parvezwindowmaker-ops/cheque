import type { DatabaseSync } from 'node:sqlite';
import type { Beneficiary } from '@chequeleaf/shared';
import ExcelJS from 'exceljs';

export interface ExportFilter {
  from?: string;
  to?: string;
  q?: string;
  importId?: number;
}

interface PartyExportRow {
  partyName: string;
  count: number;
  totalPaise: number;
  firstDate: string;
  lastDate: string;
  beneficiary: string;
}

interface ChequeExportRow {
  date: string;
  partyName: string;
  amountPaise: number;
  chequeNo: string;
  crossing: string;
  isRtgs: number;
  purpose: string;
  layoutName: string | null;
  printedAt: string | null;
  beneficiary: string;
  billNo: string;
}

const AMOUNT_FORMAT = '#,##,##0.00';
const COUNT_FORMAT = '#,##0';
const TEXT_FORMAT = '@';

/** Makes %, _ and \ in a search ordinary characters. */
const likeText = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** YYYY-MM-DD → DD/MM/YYYY */
function dmy(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/** ISO timestamp → DD/MM/YYYY HH:mm (UTC-safe local readable text, or '' if missing). */
function printedWhen(iso: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function parseBeneficiary(raw: string): Beneficiary {
  try {
    return JSON.parse(raw) as Beneficiary;
  } catch {
    return { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' };
  }
}

function styleHeader(sheet: ExcelJS.Worksheet): void {
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  const header = sheet.getRow(1);
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF4F2' } };
}

/**
 * Builds an `.xlsx` workbook of every party whose cheque has been printed (`status = 'printed'`),
 * with a `Parties Summary` sheet and a `Cheques` detail sheet.
 */
export async function buildPrintedChequesWorkbook(
  db: DatabaseSync,
  accountId: number,
  filter: ExportFilter = {},
): Promise<Buffer> {
  const where = [`c.account_id = ?`, `c.status = 'printed'`];
  const args: (string | number)[] = [accountId];
  if (filter.q) {
    where.push(`(c.party_name LIKE ? ESCAPE '\\' OR c.cheque_no LIKE ? ESCAPE '\\')`);
    args.push(likeText(filter.q), likeText(filter.q));
  }
  if (filter.from) { where.push('c.date >= ?'); args.push(filter.from); }
  if (filter.to) { where.push('c.date <= ?'); args.push(filter.to); }
  if (filter.importId) { where.push('c.import_id = ?'); args.push(filter.importId); }
  const clause = where.join(' AND ');

  const partyRows = db.prepare(
    `SELECT p.name AS partyName,
            COUNT(*) AS count,
            SUM(c.amount_paise) AS totalPaise,
            MIN(c.date) AS firstDate,
            MAX(c.date) AS lastDate,
            p.beneficiary AS beneficiary
       FROM cheques c
       JOIN parties p ON p.id = c.party_id
      WHERE ${clause}
      GROUP BY p.id
      ORDER BY totalPaise DESC, p.name`,
  ).all(...args) as unknown as PartyExportRow[];

  const chequeRows = db.prepare(
    `SELECT c.date AS date,
            c.party_name AS partyName,
            c.amount_paise AS amountPaise,
            c.cheque_no AS chequeNo,
            c.crossing AS crossing,
            c.is_rtgs AS isRtgs,
            c.purpose AS purpose,
            l.name AS layoutName,
            c.printed_at AS printedAt,
            c.beneficiary AS beneficiary,
            c.bill_no AS billNo
       FROM cheques c
       LEFT JOIN layouts l ON l.id = c.layout_id AND l.account_id = c.account_id
      WHERE ${clause}
      ORDER BY c.date DESC, c.id DESC`,
  ).all(...args) as unknown as ChequeExportRow[];

  const book = new ExcelJS.Workbook();
  book.creator = 'ChequeLeaf';

  // Sheet 1: Parties Summary
  const parties = book.addWorksheet('Parties Summary');
  parties.columns = [
    { header: 'Party Name', key: 'partyName', width: 30 },
    { header: 'Printed Cheques', key: 'count', width: 16, style: { numFmt: COUNT_FORMAT } },
    { header: 'Total Amount (₹)', key: 'totalAmount', width: 18, style: { numFmt: AMOUNT_FORMAT } },
    { header: 'First Cheque Date', key: 'firstDate', width: 17 },
    { header: 'Last Cheque Date', key: 'lastDate', width: 17 },
    { header: 'Beneficiary Name', key: 'benName', width: 26 },
    { header: 'A/c Type', key: 'benAccountType', width: 12 },
    { header: 'Account Number', key: 'benAccountNo', width: 22, style: { numFmt: TEXT_FORMAT } },
    { header: 'Bank Name', key: 'benBank', width: 22 },
    { header: 'IFSC Code', key: 'benIfsc', width: 15 },
    { header: 'Mobile No.', key: 'benMobile', width: 15, style: { numFmt: TEXT_FORMAT } },
  ];
  styleHeader(parties);

  for (const r of partyRows) {
    const ben = parseBeneficiary(r.beneficiary);
    parties.addRow({
      partyName: r.partyName,
      count: r.count,
      totalAmount: r.totalPaise / 100,
      firstDate: dmy(r.firstDate),
      lastDate: dmy(r.lastDate),
      benName: ben.name,
      benAccountType: ben.accountType,
      benAccountNo: ben.accountNo,
      benBank: ben.bankName,
      benIfsc: ben.ifsc,
      benMobile: ben.mobile,
    });
  }
  if (partyRows.length > 0) {
    const totalCount = partyRows.reduce((sum, r) => sum + r.count, 0);
    const totalPaise = partyRows.reduce((sum, r) => sum + r.totalPaise, 0);
    const totalRow = parties.addRow({
      partyName: 'Total',
      count: totalCount,
      totalAmount: totalPaise / 100,
    });
    totalRow.font = { bold: true };
  }

  // Sheet 2: Cheques (every printed cheque row)
  const cheques = book.addWorksheet('Cheques');
  cheques.columns = [
    { header: 'Cheque Date', key: 'date', width: 14 },
    { header: 'Name of Party', key: 'partyName', width: 30 },
    { header: 'Amount (₹)', key: 'amount', width: 16, style: { numFmt: AMOUNT_FORMAT } },
    { header: 'Cheque No.', key: 'chequeNo', width: 14, style: { numFmt: TEXT_FORMAT } },
    { header: 'Crossing', key: 'crossing', width: 13 },
    { header: 'RTGS/NEFT', key: 'rtgs', width: 12 },
    { header: 'Purpose of Payment', key: 'purpose', width: 26 },
    { header: 'Layout', key: 'layout', width: 24 },
    { header: 'Printed On', key: 'printedOn', width: 18 },
    { header: 'Beneficiary Name', key: 'benName', width: 26 },
    { header: 'A/c Type', key: 'benAccountType', width: 12 },
    { header: 'Beneficiary A/c No.', key: 'benAccountNo', width: 22, style: { numFmt: TEXT_FORMAT } },
    { header: 'Bank Name', key: 'benBank', width: 22 },
    { header: 'IFSC Code', key: 'benIfsc', width: 15 },
    { header: 'Mobile No.', key: 'benMobile', width: 15, style: { numFmt: TEXT_FORMAT } },
    { header: 'Bill No.', key: 'billNo', width: 16 },
  ];
  styleHeader(cheques);

  for (const c of chequeRows) {
    const ben = parseBeneficiary(c.beneficiary);
    cheques.addRow({
      date: dmy(c.date),
      partyName: c.partyName,
      amount: c.amountPaise / 100,
      chequeNo: c.chequeNo,
      crossing: c.crossing === 'ac_payee' ? 'A/c Payee' : 'No',
      rtgs: c.isRtgs === 1 ? 'Yes' : 'No',
      purpose: c.purpose,
      layout: c.layoutName ?? '',
      printedOn: printedWhen(c.printedAt),
      benName: ben.name,
      benAccountType: ben.accountType,
      benAccountNo: ben.accountNo,
      benBank: ben.bankName,
      benIfsc: ben.ifsc,
      benMobile: ben.mobile,
      billNo: c.billNo,
    });
  }
  if (chequeRows.length > 0) {
    const totalPaise = chequeRows.reduce((sum, c) => sum + c.amountPaise, 0);
    const totalRow = cheques.addRow({
      date: 'Total',
      partyName: `${chequeRows.length} printed cheque${chequeRows.length === 1 ? '' : 's'}`,
      amount: totalPaise / 100,
    });
    totalRow.font = { bold: true };
  }

  const out = await book.xlsx.writeBuffer();
  return Buffer.from(out);
}
