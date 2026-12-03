import { defaultFields, type FieldBox } from '@chequeleaf/shared';
import { handlesFor, moveFields } from './move-fields';

const front = (): FieldBox[] => defaultFields(202, 92).front;
const box = (fields: FieldBox[], key: string) => fields.find((f) => f.key === key)!;

describe('moveFields', () => {
  it('moves only the named fields, by the distance given', () => {
    const before = front();
    const after = moveFields(before, ['payee'], 3, -1.5, 202, 92);
    expect(box(after, 'payee')).toMatchObject({ xMm: box(before, 'payee').xMm + 3, yMm: box(before, 'payee').yMm - 1.5 });
    expect(box(after, 'figures')).toEqual(box(before, 'figures'));
  });

  it('keeps the size and style of a moved field', () => {
    const before = front();
    const after = moveFields(before, ['payee'], 1, 1, 202, 92);
    const { xMm: _x, yMm: _y, ...rest } = box(after, 'payee');
    const { xMm: _bx, yMm: _by, ...restBefore } = box(before, 'payee');
    expect(rest).toEqual(restBefore);
  });

  it('stops at the edge of the leaf', () => {
    const before = front();
    const after = moveFields(before, ['payee'], -500, -500, 202, 92);
    expect(box(after, 'payee')).toMatchObject({ xMm: 0, yMm: 0 });
    const far = moveFields(before, ['payee'], 500, 500, 202, 92);
    expect(box(far, 'payee').xMm + box(far, 'payee').wMm).toBe(202);
    expect(box(far, 'payee').yMm + box(far, 'payee').hMm).toBe(92);
  });

  it('moves fields that belong together by the same distance, so their spacing is kept', () => {
    const before = front();
    const gap = box(before, 'dateLast').xMm - box(before, 'dateFirst').xMm;
    const after = moveFields(before, ['dateFirst', 'dateLast'], 500, 0, 202, 92);
    expect(box(after, 'dateLast').xMm - box(after, 'dateFirst').xMm).toBe(gap);
    expect(box(after, 'dateLast').xMm + box(after, 'dateLast').wMm).toBe(202);
  });

  it('does not change the list it was given', () => {
    const before = front();
    const copy = structuredClone(before);
    moveFields(before, ['payee'], 5, 5, 202, 92);
    expect(before).toEqual(copy);
  });
});

describe('handlesFor', () => {
  it('gives the front one handle for each detail, with the date as a single handle', () => {
    const handles = handlesFor(front(), 'front');
    expect(handles.map((h) => h.key)).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
    expect(handles.map((h) => h.label)).toEqual([
      'Payee name', 'Date', 'Amount in words, line 1', 'Amount in words, line 2', 'Amount in figures', 'A/c Payee crossing',
    ]);
  });

  it('stretches the date handle from the first digit to the last', () => {
    const fields = front();
    const date = handlesFor(fields, 'front').find((h) => h.key === 'date')!;
    const first = box(fields, 'dateFirst');
    const last = box(fields, 'dateLast');
    expect(date.keys).toEqual(['dateFirst', 'dateLast']);
    expect(date.xMm).toBe(first.xMm);
    expect(date.xMm + date.wMm).toBe(last.xMm + first.wMm);
  });

  it('leaves out fields that are switched off', () => {
    const fields = front().map((f) => (f.key === 'words2' || f.key === 'dateFirst' ? { ...f, enabled: false } : f));
    expect(handlesFor(fields, 'front').map((h) => h.key)).toEqual(['payee', 'words1', 'figures', 'crossing']);
  });

  it('gives the back one handle for each field', () => {
    const back = defaultFields(202, 92).back;
    expect(handlesFor(back, 'back').map((h) => h.keys)).toEqual(back.map((f) => [f.key]));
  });
});
