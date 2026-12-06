import { describe, expect, it } from 'vitest';
import { defaultFields, defaultSettings, emptyBeneficiary } from './defaults.js';
import { breakWords, buildPrintItems, dateBoxes } from './render.js';
import type { ChequeInput, FieldBox, Layout, MeasureMm, Settings } from './types.js';

const measureMm: MeasureMm = (t) => t.length * 2;

function makeLayout(change?: (fields: Record<string, FieldBox>, layout: Layout) => void): Layout {
  const { front, back } = defaultFields(202, 92);
  const layout: Layout = {
    id: 1, name: 'Test', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial',
    offsetXMm: 0, offsetYMm: 0, front, back, design: 'standard', hasFrontImage: false, hasBackImage: false,
  };
  const byKey: Record<string, FieldBox> = {};
  [...front, ...back].forEach((f) => { byKey[f.key] = f; });
  byKey.words1.wMm = 60;
  byKey.words2.wMm = 50;
  Object.assign(byKey.dateFirst, { xMm: 150, wMm: 5 });
  Object.assign(byKey.dateLast, { xMm: 185, wMm: 5 });
  change?.(byKey, layout);
  return layout;
}

const settings: Settings = defaultSettings('Test');

function makeCheque(change: Partial<ChequeInput> = {}): ChequeInput {
  return {
    date: '2026-01-05', partyName: 'HP Power Pvt Ltd.', amountPaise: 105490800, chequeNo: '200494',
    crossing: 'ac_payee', purpose: 'Against Bill No. 30', isRtgs: false, billNo: '',
    beneficiary: emptyBeneficiary(), layoutId: null, ...change,
  };
}

function build(over: { cheque?: ChequeInput; layout?: Layout; settings?: Settings; side?: 'front' | 'back' } = {}) {
  return buildPrintItems({
    cheque: over.cheque ?? makeCheque(), layout: over.layout ?? makeLayout(),
    settings: over.settings ?? settings, side: over.side ?? 'front', measureMm,
  });
}
type Result = ReturnType<typeof build>;
const get = (r: Result, key: string) => r.items.find((i) => i.key === key);
const digits = [0, 1, 2, 3, 4, 5, 6, 7];

describe('buildPrintItems, front', () => {
  it('builds every front item', () => {
    const r = build();
    expect(get(r, 'payee')?.text).toBe('**HP Power Pvt Ltd.**');
    expect(get(r, 'figures')?.text).toBe('**10,54,908/-');
    expect(get(r, 'words1')?.text).toBe('**Ten Lakh Fifty Four Thousand');
    expect(get(r, 'words2')?.text).toBe('Nine Hundred Eight Only/-');
    expect(digits.map((n) => get(r, `date${n}`)?.text)).toEqual(['0', '5', '0', '1', '2', '0', '2', '6']);
    expect(digits.map((n) => get(r, `date${n}`)?.xMm)).toEqual([150, 155, 160, 165, 170, 175, 180, 185]);
    expect(get(r, 'crossing')).toMatchObject({ kind: 'crossing', text: 'A/c Payee', rotationDeg: -30 });
    expect(r.warnings).toEqual([]);
    expect(r.blocked).toBe(false);
  });

  it('leaves the crossing out when the cheque has none', () => {
    expect(get(build({ cheque: makeCheque({ crossing: 'none' }) }), 'crossing')).toBeUndefined();
  });

  it('applies upper case to payee and words only', () => {
    const r = build({ settings: { ...settings, textCase: 'upper' } });
    expect(get(r, 'payee')?.text).toBe('**HP POWER PVT LTD.**');
    expect(get(r, 'words1')?.text).toBe('**TEN LAKH FIFTY FOUR THOUSAND');
    expect(get(r, 'words2')?.text).toBe('NINE HUNDRED EIGHT ONLY/-');
    expect(get(r, 'figures')?.text).toBe('**10,54,908/-');
    expect(get(r, 'crossing')?.text).toBe('A/c Payee');
  });

  it('prints the self text as payee on an RTGS cheque', () => {
    expect(get(build({ cheque: makeCheque({ isRtgs: true }) }), 'payee')?.text).toBe('**Yourself**');
  });

  it('leaves a disabled field out', () => {
    const r = build({ layout: makeLayout((f) => { f.figures.enabled = false; }) });
    expect(get(r, 'figures')).toBeUndefined();
    expect(get(r, 'payee')).toBeDefined();
  });

  it('moves every item by the layout offsets', () => {
    const base = build();
    const moved = build({ layout: makeLayout((_f, l) => { l.offsetXMm = 1.5; l.offsetYMm = -0.5; }) });
    expect(moved.items.length).toBe(base.items.length);
    moved.items.forEach((item, n) => {
      expect(item.xMm).toBe(base.items[n].xMm + 1.5);
      expect(item.yMm).toBe(base.items[n].yMm - 0.5);
    });
  });

  it('leaves the fine adjustment out of what is drawn on screen', () => {
    const base = build();
    const layout = makeLayout((_f, l) => { l.offsetXMm = 1.5; l.offsetYMm = -0.5; });
    const onScreen = buildPrintItems({ cheque: makeCheque(), layout, settings, side: 'front', measureMm, forScreen: true });
    expect(onScreen.items.map((i) => [i.xMm, i.yMm])).toEqual(base.items.map((i) => [i.xMm, i.yMm]));
  });

  it('blocks printing when the words do not fit both lines', () => {
    const r = build({ layout: makeLayout((f) => { f.words2.wMm = 40; }) });
    expect(r.warnings).toContain('words_overflow');
    expect(r.blocked).toBe(true);
  });

  it('blocks printing when line 2 is needed but switched off', () => {
    const r = build({ layout: makeLayout((f) => { f.words2.enabled = false; }) });
    expect(r.warnings).toContain('words_overflow');
    expect(r.blocked).toBe(true);
    expect(get(r, 'words2')).toBeUndefined();
  });

  it('prints all the words on line 2 when line 1 is switched off', () => {
    const r = build({ layout: makeLayout((f) => { f.words1.enabled = false; f.words2.wMm = 120; }) });
    expect(get(r, 'words1')).toBeUndefined();
    expect(get(r, 'words2')?.text).toBe('**Ten Lakh Fifty Four Thousand Nine Hundred Eight Only/-');
    expect(r.blocked).toBe(false);
  });

  it('blocks printing when line 1 is off and line 2 alone is too short for the words', () => {
    const r = build({ layout: makeLayout((f) => { f.words1.enabled = false; }) });
    expect(r.warnings).toContain('words_overflow');
    expect(r.blocked).toBe(true);
  });

  it('warns about a long payee without blocking', () => {
    const r = build({ cheque: makeCheque({ partyName: 'A'.repeat(120) }) });
    expect(r.warnings).toContain('payee_overflow');
    expect(r.blocked).toBe(false);
  });

  it('warns about figures wider than their box without blocking', () => {
    const r = build({ layout: makeLayout((f) => { f.figures.wMm = 10; }) });
    expect(r.warnings).toContain('figures_overflow');
    expect(r.blocked).toBe(false);
  });
});

describe('buildPrintItems, back', () => {
  it('prints filled beneficiary fields only', () => {
    const beneficiary = { ...emptyBeneficiary(), name: 'HP Power Pvt Ltd.', ifsc: 'HDFC0001234' };
    const r = build({ cheque: makeCheque({ beneficiary, billNo: 'B-12' }), side: 'back' });
    expect(r.items.map((i) => i.key)).toEqual(['benName', 'benIfsc', 'billNo']);
    expect(get(r, 'benIfsc')?.text).toBe('HDFC0001234');
    expect(get(r, 'billNo')?.text).toBe('B-12');
  });
});

describe('breakWords', () => {
  const len2 = (s: string) => s.length * 2;

  it('keeps one line when it fits', () => {
    expect(breakWords('One Only', 60, 50, len2)).toEqual({ line1: 'One Only', line2: '', fits: true });
  });

  it('breaks at a word boundary with line 1 as full as possible', () => {
    expect(breakWords('aaaa bbbb cccc', 18, 10, len2)).toEqual({ line1: 'aaaa bbbb', line2: 'cccc', fits: true });
  });

  it('reports a second line that is too long', () => {
    expect(breakWords('aaaa bbbb cccc dddd', 18, 10, len2).fits).toBe(false);
  });
});

describe('dateBoxes', () => {
  it('spaces eight boxes evenly from the first to the last', () => {
    const first = { xMm: 10, yMm: 5, wMm: 4, hMm: 6 } as FieldBox;
    const last = { xMm: 45, yMm: 5, wMm: 4, hMm: 6 } as FieldBox;
    const boxes = dateBoxes(first, last);
    expect(boxes.map((b) => b.xMm)).toEqual([10, 15, 20, 25, 30, 35, 40, 45]);
    expect(boxes.every((b) => b.yMm === 5 && b.wMm === 4 && b.hMm === 6)).toBe(true);
  });
});
