import { describe, expect, it } from 'vitest';
import {
  DESIGN_KEYS, FONTS, READY_LAYOUTS, STANDARD_LAYOUT_NAME, chequeDesign, defaultFields, defaultSettings, readyLayoutFields, sampleCheque,
  upgradeFrontFields,
} from './defaults.js';
import { dateBoxes } from './render.js';
import type { DesignMark } from './design.js';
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
    expect(d.front.map((f) => f.key)).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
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
        const date = field(front, 'date');
        // Eight boxes inside the date strip, each wide enough for a printed digit.
        expect(date.wMm / 8).toBeGreaterThanOrEqual(4);
        // Payee, then the two lines of words, from top to bottom; the date above the payee line.
        const payee = field(front, 'payee');
        const words1 = field(front, 'words1');
        const words2 = field(front, 'words2');
        expect(date.yMm).toBeLessThan(payee.yMm);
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

    it('upgrades old two-box date layouts without shifting any digit', () => {
      const current = defaultFields(202, 92).front;
      const base = current[1];
      const legacy = current.flatMap((f) => (f.key === 'date'
        ? [
          { ...base, key: 'dateFirst', xMm: 152, yMm: 8, wMm: 5, hMm: 6 },
          { ...base, key: 'dateLast', xMm: 190, yMm: 8, wMm: 5, hMm: 6 },
        ]
        : [f]));
      const upgraded = upgradeFrontFields(legacy, 202, 92);
      expect(upgraded.map((f) => f.key)).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
      const boxes = dateBoxes(upgraded.find((f) => f.key === 'date')!);
      const oldPitch = (190 - 152) / 7;
      boxes.forEach((b, n) => {
        expect(b.xMm + b.wMm / 2).toBeCloseTo(152 + 2.5 + oldPitch * n, 1);
      });
    });
  });

  describe('printed designs', () => {
    const lineAfter = (marks: DesignMark[], label: string) => {
      const text = marks.find((m) => m.kind === 'text' && m.text === label);
      if (text?.kind !== 'text') throw new Error(`no "${label}"`);
      const line = marks.find((m) => m.kind === 'line' && Math.abs(m.y1 - (text.y + 0.8)) < 0.01 && m.x1 > text.x);
      if (line?.kind !== 'line') throw new Error(`no line after "${label}"`);
      return line;
    };

    it('offers a design for each ready-made layout, and a plain leaf', () => {
      expect(DESIGN_KEYS).toEqual(['standard', 'sbi', 'hdfc', 'icici', 'none']);
      for (const ready of READY_LAYOUTS) expect(chequeDesign(ready.key)).toMatchObject({ key: ready.key, name: ready.name });
      expect(chequeDesign('none')).toBeNull();
      expect(chequeDesign('no-such-bank')).toBeNull();
    });

    for (const ready of READY_LAYOUTS) {
      describe(ready.name, () => {
        const marks = ready.design.marks;
        const field = (key: string) => ready.front.find((f) => f.key === key)!;

        it('stays on the leaf', () => {
          for (const m of marks) {
            const [x1, y1, x2, y2] = m.kind === 'line' ? [m.x1, m.y1, m.x2, m.y2]
              : m.kind === 'rect' ? [m.x, m.y, m.x + m.w, m.y + m.h] : [m.x, m.y, m.x, m.y];
            expect(Math.min(x1, x2)).toBeGreaterThanOrEqual(0);
            expect(Math.max(x1, x2)).toBeLessThanOrEqual(ready.widthMm);
            expect(Math.min(y1, y2)).toBeGreaterThanOrEqual(0);
            expect(Math.max(y1, y2)).toBeLessThanOrEqual(ready.heightMm);
          }
        });

        it('puts the payee and the first words line just above their printed lines', () => {
          for (const [label, key] of [['Pay', 'payee'], ['Rupees', 'words1']]) {
            const line = lineAfter(marks, label);
            const f = field(key);
            expect(line.y1).toBeGreaterThan(f.yMm + f.hMm / 2);
            expect(line.y1).toBeLessThanOrEqual(f.yMm + f.hMm + 1);
            expect(line.x1).toBeLessThanOrEqual(f.xMm);
          }
        });

        it('draws the eight date boxes where the date digits print', () => {
          const printed = marks.filter((m) => m.kind === 'rect' && m.w < 6);
          const digits = dateBoxes(field('date'));
          expect(printed).toHaveLength(8);
          printed.forEach((m, n) => {
            if (m.kind !== 'rect') throw new Error('not a box');
            expect(Math.abs(m.x + m.w / 2 - (digits[n].xMm + digits[n].wMm / 2))).toBeLessThan(0.8);
            expect(Math.abs(m.y + m.h / 2 - (digits[n].yMm + digits[n].hMm / 2))).toBeLessThan(1);
          });
        });

        it('puts the amount in figures inside the ₹ box', () => {
          const f = field('figures');
          const box = marks.find((m) => m.kind === 'rect' && m.x <= f.xMm && m.x + m.w >= f.xMm + f.wMm);
          if (box?.kind !== 'rect') throw new Error('no ₹ box around the figures');
          expect(f.yMm + f.hMm / 2).toBeGreaterThan(box.y);
          expect(f.yMm + f.hMm / 2).toBeLessThan(box.y + box.h);
        });
      });
    }
  });
});
