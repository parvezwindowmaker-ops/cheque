import type { BackKey, Beneficiary, Cheque, FieldBox, FrontKey, Settings } from './types.js';

export const FONTS = ['Arial', 'Calibri', 'Times New Roman', 'Courier New', 'Verdana'];

export const STANDARD_WIDTH_MM = 202;
export const STANDARD_HEIGHT_MM = 92;
/** The name of the ready-made layout every account starts with. */
export const STANDARD_LAYOUT_NAME = 'Standard cheque (CTS-2010)';

export function defaultSettings(businessName: string): Settings {
  return {
    businessName,
    payeeStart: '**',
    payeeEnd: '**',
    figuresStart: '**',
    figuresEnd: '/-',
    wordsStart: '**',
    wordsEnd: '/-',
    textCase: 'normal',
    selfText: 'Yourself',
  };
}

export function emptyBeneficiary(): Beneficiary {
  return { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' };
}

// Starting positions on a standard 202 x 92 mm leaf: [key, x, y, w, h]. The user drags them into place.
const FRONT: [FrontKey, number, number, number, number][] = [
  ['payee', 22, 20, 150, 7],
  ['dateFirst', 152, 8, 5, 6],
  ['dateLast', 190, 8, 5, 6],
  ['words1', 30, 29, 120, 7],
  ['words2', 12, 37, 110, 7],
  ['figures', 158, 34, 38, 8],
  ['crossing', 75, 3, 35, 12],
];
const BACK: BackKey[] = ['benName', 'benAccountNo', 'benAccountType', 'benBank', 'benIfsc', 'benMobile', 'billNo'];

const round2 = (n: number) => Math.round(n * 100) / 100;

export function defaultFields(widthMm: number, heightMm: number): { front: FieldBox[]; back: FieldBox[] } {
  const sx = widthMm / STANDARD_WIDTH_MM;
  const sy = heightMm / STANDARD_HEIGHT_MM;
  const box = (key: FrontKey | BackKey, x: number, y: number, w: number, h: number): FieldBox => ({
    key,
    xMm: round2(x * sx),
    yMm: round2(y * sy),
    wMm: round2(w * sx),
    hMm: round2(h * sy),
    fontPt: 12,
    bold: true,
    align: key === 'crossing' ? 'center' : 'left',
    enabled: true,
    rotationDeg: key === 'crossing' ? -30 : 0,
  });
  return {
    front: FRONT.map(([key, x, y, w, h]) => box(key, x, y, w, h)),
    back: BACK.map((key, n) => box(key, 60, 10 + 10 * n, 120, 7)),
  };
}

/** A made-up cheque used for the test print and the layout editor's sample view. */
export function sampleCheque(): Cheque {
  return {
    id: 0,
    date: '2026-01-05',
    partyName: 'Sample Party Name Pvt Ltd',
    amountPaise: 12345678,
    chequeNo: '000001',
    crossing: 'ac_payee',
    purpose: 'Sample',
    isRtgs: false,
    billNo: 'BILL-001',
    beneficiary: {
      name: 'Sample Beneficiary',
      accountNo: '123456789012',
      accountType: 'Current',
      bankName: 'Sample Bank',
      ifsc: 'SMPL0001234',
      mobile: '9000000000',
    },
    layoutId: null,
    status: 'not_printed',
    printedAt: null,
    importId: null,
  };
}
