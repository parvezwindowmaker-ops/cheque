import { defaultFields, type Cheque, type Layout } from '@chequeleaf/shared';
import { batchOrder, canPrintBack, nextUnprinted, resolveLayout } from './print-job';

const cheque = (over: Partial<Cheque>): Cheque => ({
  id: 1, date: '2026-01-05', partyName: 'HP Power', amountPaise: 50000, chequeNo: '', crossing: 'ac_payee', purpose: '',
  isRtgs: false, billNo: '', beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' },
  layoutId: null, status: 'not_printed', printedAt: null, importId: null, ...over,
});
const layout = (over: Partial<Layout>): Layout => ({
  id: 1, name: 'HDFC', isDefault: false, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), design: 'standard', hasFrontImage: true, hasBackImage: false, ...over,
});

describe('print job helpers', () => {
  const layouts = [layout({ id: 1 }), layout({ id: 2, isDefault: true }), layout({ id: 3 })];

  it('uses the cheque’s own layout, else the default', () => {
    expect(resolveLayout(cheque({ layoutId: 3 }), layouts)?.id).toBe(3);
    expect(resolveLayout(cheque({ layoutId: null }), layouts)?.id).toBe(2);
    expect(resolveLayout(cheque({ layoutId: null }), [])).toBeNull();
    expect(resolveLayout(cheque({ layoutId: 9 }), layouts)?.id).toBe(2);
  });

  it('prints a batch in cheque-number order, unnumbered ones last', () => {
    const list = [cheque({ id: 1, chequeNo: '000300' }), cheque({ id: 2, chequeNo: '' }), cheque({ id: 3, chequeNo: '000100' }), cheque({ id: 4, chequeNo: '' })];
    expect(batchOrder(list).map((c) => c.id)).toEqual([3, 1, 2, 4]);
    expect(list.map((c) => c.id)).toEqual([1, 2, 3, 4]);
  });

  it('offers the back side only for an RTGS cheque on a layout that has one', () => {
    expect(canPrintBack(cheque({ isRtgs: true }), layout({ hasBackImage: true }))).toBe(true);
    expect(canPrintBack(cheque({ isRtgs: false }), layout({ hasBackImage: true }))).toBe(false);
    expect(canPrintBack(cheque({ isRtgs: true }), layout({ hasBackImage: false }))).toBe(false);
  });

  it('finds the next cheque still waiting to be printed', () => {
    const list = [cheque({ id: 1, status: 'printed' }), cheque({ id: 2 }), cheque({ id: 3 }), cheque({ id: 4, status: 'cancelled' })];
    expect(nextUnprinted(list, 2)?.id).toBe(3);
    expect(nextUnprinted(list, 3)).toBeNull();
    expect(nextUnprinted(list, 1)?.id).toBe(2);
  });
});
