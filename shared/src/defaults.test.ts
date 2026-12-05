import { describe, expect, it } from 'vitest';
import { FONTS, READY_LAYOUTS, STANDARD_LAYOUT_NAME, defaultFields, defaultSettings, readyLayoutFields, sampleCheque } from './defaults.js';
import { MAX_PAISE, MIN_PAISE } from './amount.js';
import { isValidIsoDate } from './date.js';

describe('defaults', () => {
  it('gives the standard marks', () => {
    expect(defaultSettings('X')).toEqual({
      businessName: 'X', payeeStart: '**', payeeEnd: '**', figuresStart: '**', figuresEnd: '/-',
      wordsStart: '**', wordsEnd: '/-', textCase: 'normal', selfText: 'Yourself',
    });
  });

  it('places every field inside a standard leaf', () => {
    const d = defaultFields(202, 92);
    expect(d.front.map((f) => f.key)).toEqual(['payee', 'dateFirst', 'dateLast', 'words1', 'words2', 'figures', 'crossing']);
    expect(d.back.map((f) => f.key)).toEqual(['benName', 'benAccountNo', 'benAccountType', 'benBank', 'benIfsc', 'benMobile', 'billNo']);
    const inside = (f: { xMm: number; yMm: number; wMm: number; hMm: number }) =>
      f.xMm >= 0 && f.xMm + f.wMm <= 202 && f.yMm >= 0 && f.yMm + f.hMm <= 92;
    expect(d.front.every(inside)).toBe(true);
    expect(d.back.every(inside)).toBe(true);
    expect(d.front.find((f) => f.key === 'crossing')).toMatchObject({ rotationDeg: -30, align: 'center' });
  });

  it('scales the positions for other leaf sizes', () => {
    expect(defaultFields(101, 46).front[0].xMm).toBe(defaultFields(202, 92).front[0].xMm / 2);
  });

  it('offers Arial first in the font list', () => {
    expect(FONTS).toEqual(['Arial', 'Calibri', 'Times New Roman', 'Courier New', 'Verdana']);
  });

  it('has a printable sample cheque', () => {
    const c = sampleCheque();
    expect(isValidIsoDate(c.date)).toBe(true);
    expect(c.amountPaise).toBeGreaterThanOrEqual(MIN_PAISE);
    expect(c.amountPaise).toBeLessThanOrEqual(MAX_PAISE);
    expect(c.crossing).toBe('ac_payee');
    expect(c.beneficiary.ifsc).not.toBe('');
  });

  describe('ready-made layouts', () => {
    const field = (front: { key: string }[], key: string) => front.find((f) => f.key === key) as {
      xMm: number; yMm: number; wMm: number; hMm: number;
    };

    it('offers the standard positions first, then each bank once', () => {
      expect(READY_LAYOUTS[0]).toMatchObject({ key: 'standard', name: STANDARD_LAYOUT_NAME });
      expect(READY_LAYOUTS.map((r) => r.key)).toEqual(['standard', 'sbi', 'hdfc', 'icici']);
      expect(new Set(READY_LAYOUTS.map((r) => r.name)).size).toBe(READY_LAYOUTS.length);
      expect(READY_LAYOUTS[0].front).toEqual(defaultFields(202, 92).front);
    });

    for (const ready of READY_LAYOUTS) {
      it(`places every field of "${ready.name}" sensibly on the leaf`, () => {
        const { front } = ready;
        expect(front.map((f) => f.key)).toEqual(defaultFields(202, 92).front.map((f) => f.key));
        for (const f of front) {
          expect(f.xMm).toBeGreaterThanOrEqual(0);
          expect(f.yMm).toBeGreaterThanOrEqual(0);
          expect(f.xMm + f.wMm).toBeLessThanOrEqual(ready.widthMm);
          expect(f.yMm + f.hMm).toBeLessThanOrEqual(ready.heightMm);
        }
        const first = field(front, 'dateFirst');
        const last = field(front, 'dateLast');
        // Eight boxes from the first to the last, none overlapping the next.
        expect((last.xMm - first.xMm) / 7).toBeGreaterThanOrEqual(first.wMm);
        expect(last.yMm).toBe(first.yMm);
        // Payee, then the two lines of words, from top to bottom; the date above the payee line.
        const payee = field(front, 'payee');
        const words1 = field(front, 'words1');
        const words2 = field(front, 'words2');
        expect(first.yMm).toBeLessThan(payee.yMm);
        expect(payee.yMm + payee.hMm).toBeLessThanOrEqual(words1.yMm + 0.01);
        expect(words1.yMm + words1.hMm).toBeLessThanOrEqual(words2.yMm + 0.01);
        // The second line of words ends before the figures begin.
        const figures = field(front, 'figures');
        expect(words2.xMm + words2.wMm).toBeLessThan(figures.xMm);
      });
    }

    it('gives a new layout its own copy of the fields, with the standard back', () => {
      const a = readyLayoutFields('hdfc')!;
      const b = readyLayoutFields('hdfc')!;
      expect(a).toMatchObject({ widthMm: 202, heightMm: 92 });
      a.front[0].xMm = 99;
      expect(b.front[0].xMm).not.toBe(99);
      expect(a.back).toEqual(defaultFields(202, 92).back);
      expect(readyLayoutFields('no-such-bank')).toBeNull();
    });
  });
});
