import { describe, expect, it } from 'vitest';
import { FONTS, defaultFields, defaultSettings, sampleCheque } from './defaults.js';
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
});
