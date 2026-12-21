import { NO_DESIGN, designMarks, type ChequeDesign, type PrintedLines } from './design.js';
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
  ['date', 152, 8, 44, 6],
  ['words1', 30, 29, 120, 7],
  ['words2', 12, 37, 110, 7],
  ['figures', 158, 34, 38, 8],
  ['crossing', 75, 3, 35, 12],
];
const BACK: BackKey[] = ['benName', 'benAccountNo', 'benAccountType', 'benBank', 'benIfsc', 'benMobile', 'billNo'];

const round2 = (n: number) => Math.round(n * 100) / 100;

function box(key: FrontKey | BackKey, x: number, y: number, w: number, h: number, sx = 1, sy = 1): FieldBox {
  return {
    key,
    xMm: round2(x * sx),
    yMm: round2(y * sy),
    wMm: round2(w * sx),
    hMm: round2(h * sy),
    fontPt: 12,
    bold: true,
    align: key === 'crossing' || key === 'date' ? 'center' : 'left',
    enabled: true,
    rotationDeg: key === 'crossing' ? -30 : 0,
  };
}

export function defaultFields(widthMm: number, heightMm: number): { front: FieldBox[]; back: FieldBox[] } {
  const sx = widthMm / STANDARD_WIDTH_MM;
  const sy = heightMm / STANDARD_HEIGHT_MM;
  return {
    front: FRONT.map(([key, x, y, w, h]) => box(key, x, y, w, h, sx, sy)),
    back: BACK.map((key, n) => box(key, 60, 10 + 10 * n, 120, 7, sx, sy)),
  };
}

/** A starting point for a new layout: the standard positions, or those of one bank's leaf. */
export interface ReadyLayout {
  key: string;
  /** Also the name a layout made from it gets unless the owner types another. */
  name: string;
  /** Where the positions come from, shown when it is chosen. */
  note: string;
  widthMm: number;
  heightMm: number;
  front: FieldBox[];
  /** The printed lines of the leaf, drawn behind the fields on screen. */
  design: ChequeDesign;
}

type Place = [x: number, y: number, w: number, h: number];

/**
 * Positions measured on sample leaves of each bank (202 x 92 mm), photographed or scanned, straightened and read
 * against a millimetre grid. A field box sits so its text lands just above the printed line; the date boxes match the
 * printed ones. Banks reprint their leaves now and then and photos are not exact, so each is good to about 2 mm.
 */
const BANKS: { key: string; name: string; front: Record<FrontKey, Place>; printed: PrintedLines }[] = [
  {
    key: 'sbi',
    name: 'State Bank of India (SBI)',
    front: {
      payee: [20, 22.8, 125, 6],
      date: [150.2, 10.4, 39.2, 4.6],
      words1: [33, 30.5, 160, 6],
      words2: [10, 38, 122, 6],
      figures: [158, 36.2, 37, 6],
      crossing: [75, 3, 35, 12],
    },
    printed: {
      pay: { y: 27.8, x: 19 },
      words: [{ y: 35.5, x: 32 }, { y: 43, x: 9 }],
      amount: { x1: 145.5, y1: 35.5, x2: 197, y2: 43, cellEnd: 156.2 },
      date: { x: 150.2, y: 10.4, pitch: 4.9, h: 4.6 },
    },
  },
  {
    key: 'hdfc',
    name: 'HDFC Bank',
    front: {
      payee: [16, 16.3, 155, 6],
      date: [150.2, 3.4, 41.6, 4.6],
      words1: [22, 24.6, 170, 6],
      words2: [9, 33.5, 118, 6],
      figures: [160, 31.3, 34, 6],
      crossing: [75, 3, 35, 12],
    },
    printed: {
      pay: { y: 21.3, x: 15 },
      words: [{ y: 29.6, x: 21 }, { y: 38.5, x: 8 }],
      amount: { x1: 143, y1: 29.5, x2: 195.4, y2: 39.2, cellEnd: 158.3 },
      date: { x: 150.2, y: 3.4, pitch: 5.2, h: 4.6 },
    },
  },
  {
    key: 'icici',
    name: 'ICICI Bank',
    front: {
      payee: [15, 20, 150, 6],
      date: [152, 6.6, 39.44, 4.6],
      words1: [21, 28.7, 171, 6],
      words2: [8, 37.7, 132, 6],
      figures: [156, 34.3, 36, 6],
      crossing: [75, 3, 35, 12],
    },
    printed: {
      pay: { y: 25, x: 14 },
      words: [{ y: 33.7, x: 20 }, { y: 42.7, x: 7 }],
      amount: { x1: 143.4, y1: 33, x2: 193.4, y2: 41.6, cellEnd: 154.1 },
      date: { x: 152, y: 6.6, pitch: 4.93, h: 4.6 },
    },
  },
];

/** Typical printed lines for the standard positions: each field's text sits just above its line. */
const STANDARD_PRINTED: PrintedLines = {
  pay: { y: 26.5, x: 21 },
  words: [{ y: 35.5, x: 29 }, { y: 43.5, x: 11 }],
  amount: { x1: 149, y1: 35.5, x2: 197, y2: 43.5, cellEnd: 157 },
  date: { x: 152, y: 8, pitch: 5.5, h: 6 },
};

const design = (key: string, name: string, printed: PrintedLines): ChequeDesign => ({
  key, name, widthMm: STANDARD_WIDTH_MM, heightMm: STANDARD_HEIGHT_MM,
  marks: designMarks(printed, STANDARD_WIDTH_MM, STANDARD_HEIGHT_MM),
});

export const READY_LAYOUTS: ReadyLayout[] = [
  {
    key: 'standard',
    name: STANDARD_LAYOUT_NAME,
    note: 'Common positions on a standard 202 × 92 mm leaf, to drag into place for any bank.',
    widthMm: STANDARD_WIDTH_MM,
    heightMm: STANDARD_HEIGHT_MM,
    front: defaultFields(STANDARD_WIDTH_MM, STANDARD_HEIGHT_MM).front,
    design: design('standard', STANDARD_LAYOUT_NAME, STANDARD_PRINTED),
  },
  ...BANKS.map((bank) => ({
    key: bank.key,
    name: bank.name,
    note: `Measured on a sample ${bank.name} leaf. Leaves differ a little between print runs, so do one test print on plain paper first.`,
    widthMm: STANDARD_WIDTH_MM,
    heightMm: STANDARD_HEIGHT_MM,
    front: FRONT.map(([key]) => box(key, ...bank.front[key])),
    design: design(bank.key, bank.name, bank.printed),
  })),
];

/** The designs a layout can show behind its fields, by key, and the key for a plain leaf. */
export const DESIGN_KEYS: string[] = [...READY_LAYOUTS.map((r) => r.key), NO_DESIGN];

/** The printed design with this key, or null for a plain leaf or an unknown key. */
export function chequeDesign(key: string): ChequeDesign | null {
  return READY_LAYOUTS.find((r) => r.key === key)?.design ?? null;
}

/** The fields a new layout made from a ready-made one starts with, or null for an unknown key. */
export function readyLayoutFields(key: string): { widthMm: number; heightMm: number; front: FieldBox[]; back: FieldBox[] } | null {
  const ready = READY_LAYOUTS.find((r) => r.key === key);
  if (!ready) return null;
  return {
    widthMm: ready.widthMm,
    heightMm: ready.heightMm,
    front: ready.front.map((f) => ({ ...f })),
    back: defaultFields(ready.widthMm, ready.heightMm).back,
  };
}

/**
 * Upgrades a layout's front fields from the old two-box date (`dateFirst` and `dateLast`) to the single
 * eight-cell `date` strip, keeping every printed digit at the same position. Layouts already on `date` stay as they are.
 */
export function upgradeFrontFields(
  front: readonly (Omit<FieldBox, 'key'> & { key: string })[],
  widthMm = STANDARD_WIDTH_MM,
  heightMm = STANDARD_HEIGHT_MM,
): FieldBox[] {
  if (front.some((f) => f.key === 'date')) {
    return front.filter((f) => f.key !== 'dateFirst' && f.key !== 'dateLast') as FieldBox[];
  }
  const first = front.find((f) => f.key === 'dateFirst');
  if (!first) return front as FieldBox[];
  const last = front.find((f) => f.key === 'dateLast');
  const pitch = last && last.xMm > first.xMm ? (last.xMm - first.xMm) / 7 : first.wMm;
  const wMm = round2(Math.min(Math.max(pitch * 8, 8), widthMm));
  const xMm = round2(Math.min(Math.max(first.xMm + (first.wMm - pitch) / 2, 0), widthMm - wMm));
  const hMm = round2(Math.min(Math.max(first.hMm, 1), heightMm));
  const yMm = round2(Math.min(Math.max(first.yMm, 0), heightMm - hMm));
  const dateField: FieldBox = {
    ...first,
    key: 'date',
    xMm,
    yMm,
    wMm,
    hMm,
    align: 'center',
    rotationDeg: 0,
  };
  return front.flatMap((f): FieldBox[] => {
    if (f.key === 'dateFirst') return [dateField];
    if (f.key === 'dateLast') return [];
    return [f as FieldBox];
  });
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
