import { defaultFields, type FieldBox } from '@chequeleaf/shared';
import { handlesFor, moveFields, resizeField } from './move-fields';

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
    const gap = box(before, 'words2').yMm - box(before, 'words1').yMm;
    const after = moveFields(before, ['words1', 'words2'], 0, 500, 202, 92);
    expect(box(after, 'words2').yMm - box(after, 'words1').yMm).toBe(gap);
    expect(box(after, 'words2').yMm + box(after, 'words2').hMm).toBe(92);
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

  it('gives the date handle the full width of the eight-box date strip', () => {
    const fields = front();
    const date = handlesFor(fields, 'front').find((h) => h.key === 'date')!;
    const dateField = box(fields, 'date');
    expect(date.keys).toEqual(['date']);
    expect(date.xMm).toBe(dateField.xMm);
    expect(date.wMm).toBe(dateField.wMm);
  });

  it('leaves out fields that are switched off', () => {
    const fields = front().map((f) => (f.key === 'words2' || f.key === 'date' ? { ...f, enabled: false } : f));
    expect(handlesFor(fields, 'front').map((h) => h.key)).toEqual(['payee', 'words1', 'figures', 'crossing']);
  });

  it('resizes the date strip while keeping it at least 16 mm wide and on the leaf', () => {
    const before = front();
    const wider = resizeField(before, 'date', 4, 1, 202, 92);
    expect(box(wider, 'date')).toMatchObject({ xMm: 152, wMm: 48, hMm: 7 });
    const clamped = resizeField(before, 'date', 200, 0, 202, 92);
    expect(box(clamped, 'date')).toMatchObject({ xMm: 152, wMm: 50 });
    const narrow = resizeField(before, 'date', -200, 0, 202, 92);
    expect(box(narrow, 'date').wMm).toBe(16);
  });

  it('gives the back one handle for each field', () => {
    const back = defaultFields(202, 92).back;
    expect(handlesFor(back, 'back').map((h) => h.keys)).toEqual(back.map((f) => [f.key]));
  });
});
