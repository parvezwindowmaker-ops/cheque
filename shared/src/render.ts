import { amountToWords, formatFigures } from './amount.js';
import { dateDigits } from './date.js';
import { upgradeFrontFields } from './defaults.js';
import type { ChequeInput, FieldBox, Layout, MeasureMm, PrintItem, PrintWarning, Settings } from './types.js';

type Box = { xMm: number; yMm: number; wMm: number; hMm: number };
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The eight equal digit boxes (DDMMYYYY) inside the layout's date strip. */
export function dateBoxes(date: Pick<FieldBox, 'xMm' | 'yMm' | 'wMm' | 'hMm'>): Box[] {
  const cellW = date.wMm / 8;
  return Array.from({ length: 8 }, (_, n) => ({
    xMm: round2(date.xMm + cellW * n),
    yMm: date.yMm,
    wMm: round2(cellW),
    hMm: date.hMm,
  }));
}

/**
 * Splits text over two lines at a space, filling line 1 as far as it goes.
 * `line2Mm` is null when there is no second line. `fits` is false when text is left over or line 2 is too long.
 */
export function breakWords(
  text: string,
  line1Mm: number,
  line2Mm: number | null,
  measure: (s: string) => number,
): { line1: string; line2: string; fits: boolean } {
  if (measure(text) <= line1Mm) return { line1: text, line2: '', fits: true };
  const words = text.split(' ');
  let count = 1;
  while (count < words.length && measure(words.slice(0, count + 1).join(' ')) <= line1Mm) count++;
  const line1 = words.slice(0, count).join(' ');
  const line2 = words.slice(count).join(' ');
  const fits = measure(line1) <= line1Mm && line2Mm !== null && measure(line2) <= line2Mm;
  return { line1, line2, fits };
}

const BACK_VALUES: Record<string, (c: ChequeInput) => string> = {
  benName: (c) => c.beneficiary.name,
  benAccountNo: (c) => c.beneficiary.accountNo,
  benAccountType: (c) => c.beneficiary.accountType,
  benBank: (c) => c.beneficiary.bankName,
  benIfsc: (c) => c.beneficiary.ifsc,
  benMobile: (c) => c.beneficiary.mobile,
  billNo: (c) => c.billNo,
};

/** Works out exactly what is printed and where, for one side of one cheque. */
export function buildPrintItems(input: {
  cheque: ChequeInput;
  layout: Layout;
  settings: Settings;
  side: 'front' | 'back';
  measureMm: MeasureMm;
  /**
   * True for a preview over the cheque picture. The layout's fine adjustment corrects for where a printer
   * puts the page, so it moves what goes to paper and is left out of what is drawn on screen.
   */
  forScreen?: boolean;
}): { items: PrintItem[]; warnings: PrintWarning[]; blocked: boolean } {
  const { cheque, settings, side, measureMm } = input;
  const layout = input.forScreen ? { ...input.layout, offsetXMm: 0, offsetYMm: 0 } : input.layout;
  const items: PrintItem[] = [];
  const warnings: PrintWarning[] = [];
  let blocked = false;

  const cased = (s: string) => (settings.textCase === 'upper' ? s.toUpperCase() : s);
  const width = (text: string, f: FieldBox) => measureMm(text, f.fontPt, f.bold);
  const add = (f: FieldBox, text: string, over: Partial<PrintItem> = {}) => {
    items.push({
      key: f.key,
      kind: 'text',
      text,
      xMm: f.xMm + layout.offsetXMm,
      yMm: f.yMm + layout.offsetYMm,
      wMm: f.wMm,
      hMm: f.hMm,
      fontPt: f.fontPt,
      bold: f.bold,
      align: f.align,
      rotationDeg: f.rotationDeg,
      ...over,
    });
  };

  if (side === 'back') {
    for (const f of layout.back) {
      const text = BACK_VALUES[f.key]?.(cheque) ?? '';
      if (f.enabled && text !== '') add(f, text);
    }
    return { items, warnings, blocked };
  }

  const front = upgradeFrontFields(layout.front, layout.widthMm, layout.heightMm);
  const field = (key: string) => front.find((f) => f.key === key);
  const on = (f: FieldBox | undefined): f is FieldBox => f !== undefined && f.enabled;

  const payee = field('payee');
  if (on(payee)) {
    const name = cheque.isRtgs ? settings.selfText : cheque.partyName;
    const text = cased(settings.payeeStart + name + settings.payeeEnd);
    if (width(text, payee) > payee.wMm) warnings.push('payee_overflow');
    add(payee, text);
  }

  const date = field('date');
  if (on(date)) {
    const digits = dateDigits(cheque.date);
    dateBoxes(date).forEach((box, n) => {
      add(date, digits[n], {
        key: `date${n}`,
        xMm: box.xMm + layout.offsetXMm,
        yMm: box.yMm + layout.offsetYMm,
        wMm: box.wMm,
        hMm: box.hMm,
        align: 'center',
      });
    });
  }

  const words1 = field('words1');
  const words2 = field('words2');
  // The amount in words starts on line 1. With line 1 switched off, line 2 alone carries all of it.
  const first = on(words1) ? words1 : on(words2) ? words2 : null;
  if (first) {
    const full = cased(settings.wordsStart + amountToWords(cheque.amountPaise) + settings.wordsEnd);
    const second = first === words1 && on(words2) ? words2 : null;
    const split = breakWords(full, first.wMm, second ? second.wMm : null, (s) => width(s, first));
    // Line 2 may use its own font size, so its fit is measured with its own field.
    const fits = split.line2 === ''
      ? split.fits
      : second !== null && width(split.line1, first) <= first.wMm && width(split.line2, second) <= second.wMm;
    if (!fits) {
      warnings.push('words_overflow');
      blocked = true;
    }
    add(first, split.line1);
    if (second && split.line2 !== '') add(second, split.line2);
  }

  const figures = field('figures');
  if (on(figures)) {
    const text = settings.figuresStart + formatFigures(cheque.amountPaise) + settings.figuresEnd;
    if (width(text, figures) > figures.wMm) warnings.push('figures_overflow');
    add(figures, text);
  }

  const crossing = field('crossing');
  if (on(crossing) && cheque.crossing === 'ac_payee') {
    add(crossing, 'A/c Payee', { kind: 'crossing' });
  }

  return { items, warnings, blocked };
}
