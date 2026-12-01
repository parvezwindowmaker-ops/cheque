import { describe, expect, it } from 'vitest';
import { MAX_PAISE, MIN_PAISE, amountToWords, formatFigures, parseAmountToPaise } from './amount.js';

describe('amountToWords', () => {
  const words: [number, string][] = [
    [100, 'One Only'], [2100, 'Twenty One Only'], [9900, 'Ninety Nine Only'],
    [10000, 'One Hundred Only'], [10100, 'One Hundred One Only'],
    [100000, 'One Thousand Only'], [10000000, 'One Lakh Only'], [1000000000, 'One Crore Only'],
    [105490800, 'Ten Lakh Fifty Four Thousand Nine Hundred Eight Only'],
    [18000000000, 'Eighteen Crore Only'],
    [125000000000, 'One Hundred Twenty Five Crore Only'],
    [105490850, 'Ten Lakh Fifty Four Thousand Nine Hundred Eight And Fifty Paise Only'],
    [100005, 'One Thousand And Five Paise Only'],
    [999999999999, 'Nine Hundred Ninety Nine Crore Ninety Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine And Ninety Nine Paise Only'],
  ];
  it.each(words)('amountToWords(%i)', (p, w) => expect(amountToWords(p)).toBe(w));

  it('names 1 to 20 and every tens value', () => {
    const names = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
      'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
    names.forEach((n, i) => expect(amountToWords((i + 1) * 100)).toBe(`${n} Only`));
    ['Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
      .forEach((n, i) => expect(amountToWords((i + 3) * 1000)).toBe(`${n} Only`));
  });

  it('never leaves double spaces, for every paise value', () => {
    for (let p = 1; p <= 99; p++) {
      expect(amountToWords(100000 + p)).toMatch(/^One Thousand And [A-Z][a-z]+( [A-Z][a-z]+)? Paise Only$/);
    }
  });
});

describe('formatFigures', () => {
  const figures: [number, string][] = [
    [105490800, '10,54,908'], [105490850, '10,54,908.50'], [50000, '500'], [100005, '1,000.05'],
    [125000000000, '1,25,00,00,000'], [999999999999, '9,99,99,99,999.99'],
  ];
  it.each(figures)('formatFigures(%i)', (p, f) => expect(formatFigures(p)).toBe(f));
});

describe('parseAmountToPaise', () => {
  const parsed: [string | number, number | null][] = [
    ['10,54,908.50', 105490850], ['500', 50000], [1054908, 105490800], ['₹ 1,000', 100000],
    [1054908.4999999, 105490850], ['9999999999.99', 999999999999],
    ['0.50', null], ['0', null], ['', null], ['abc', null], ['-5', null], ['12.345', null], ['10000000000', null],
  ];
  it.each(parsed)('parseAmountToPaise(%s)', (i, p) => expect(parseAmountToPaise(i)).toBe(p));

  it('reads a spreadsheet number as the spreadsheet shows it to two decimals', () => {
    expect(parseAmountToPaise(1054908.505)).toBe(105490851);
    expect(parseAmountToPaise(1.005)).toBe(101);
    expect(parseAmountToPaise(1234.5649)).toBe(123456);
    expect(parseAmountToPaise(2.675)).toBe(268);
  });

  it('exposes the limits', () => {
    expect(MIN_PAISE).toBe(100);
    expect(MAX_PAISE).toBe(999999999999);
  });
});
