export type FrontKey = 'payee' | 'dateFirst' | 'dateLast' | 'words1' | 'words2' | 'figures' | 'crossing';
export type BackKey = 'benName' | 'benAccountNo' | 'benAccountType' | 'benBank' | 'benIfsc' | 'benMobile' | 'billNo';

/** One printable field on a cheque leaf. All lengths are millimetres from the leaf's top-left corner. */
export interface FieldBox {
  key: FrontKey | BackKey;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  fontPt: number;
  bold: boolean;
  align: 'left' | 'center' | 'right';
  enabled: boolean;
  rotationDeg: number;
}

export interface Layout {
  id: number;
  name: string;
  isDefault: boolean;
  widthMm: number;
  heightMm: number;
  font: string;
  offsetXMm: number;
  offsetYMm: number;
  front: FieldBox[];
  back: FieldBox[];
  /** The printed design drawn behind the front on screen while there is no picture: a ready-made layout's key, or 'none'. */
  design: string;
  hasFrontImage: boolean;
  hasBackImage: boolean;
}

export interface Settings {
  businessName: string;
  payeeStart: string;
  payeeEnd: string;
  figuresStart: string;
  figuresEnd: string;
  wordsStart: string;
  wordsEnd: string;
  textCase: 'normal' | 'upper';
  selfText: string;
}

export type AccountType = '' | 'Saving' | 'Current' | 'OD' | 'CC' | 'Loan';

export interface Beneficiary {
  name: string;
  accountNo: string;
  accountType: AccountType;
  bankName: string;
  ifsc: string;
  mobile: string;
}

export interface ChequeInput {
  /** YYYY-MM-DD */
  date: string;
  partyName: string;
  amountPaise: number;
  /** '' or exactly six digits */
  chequeNo: string;
  crossing: 'ac_payee' | 'none';
  purpose: string;
  isRtgs: boolean;
  billNo: string;
  beneficiary: Beneficiary;
  /** null means the account's default layout at print time */
  layoutId: number | null;
}

export interface Cheque extends ChequeInput {
  id: number;
  status: 'not_printed' | 'printed' | 'cancelled';
  printedAt: string | null;
  importId: number | null;
}

export interface Party {
  id: number;
  name: string;
  beneficiary: Beneficiary;
}

export interface PrintItem {
  key: string;
  kind: 'text' | 'crossing';
  text: string;
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  fontPt: number;
  bold: boolean;
  align: 'left' | 'center' | 'right';
  rotationDeg: number;
}

export type PrintWarning = 'payee_overflow' | 'words_overflow' | 'figures_overflow';
export type MeasureMm = (text: string, fontPt: number, bold: boolean) => number;

/** Why a row of an uploaded list cannot be added to the register. */
export type ImportError =
  | 'missing_name'
  | 'bad_amount'
  | 'bad_date'
  | 'bad_cheque_no'
  | 'bad_crossing'
  | 'bad_account_type'
  | 'too_long';

export interface ImportRow {
  /** The row's number in the uploaded file; the headings are row 1. */
  rowNumber: number;
  /** What the file said, for showing back to the user. */
  raw: { name: string; amount: string; date: string; chequeNo: string };
  /** The cheque this row becomes, or null when it has problems. */
  input: ChequeInput | null;
  errors: ImportError[];
}

export interface ImportPreview {
  fileName: string;
  rows: ImportRow[];
  validCount: number;
  errorCount: number;
}

export interface ImportSummary {
  id: number;
  fileName: string;
  createdAt: string;
  rowCount: number;
  unprintedCount: number;
}
