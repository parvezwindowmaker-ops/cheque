import { clampBox, snapMm } from './geometry';

describe('geometry', () => {
  it('snaps a pixel distance to the nearest half millimetre', () => {
    expect(snapMm(101, 4)).toBe(25.5);
    expect(snapMm(99, 4)).toBe(25);
    expect(snapMm(0, 4)).toBe(0);
  });

  it('keeps a box inside the leaf', () => {
    expect(clampBox({ xMm: 200, yMm: -3, wMm: 10, hMm: 5 }, 202, 92)).toMatchObject({ xMm: 192, yMm: 0, wMm: 10, hMm: 5 });
    expect(clampBox({ xMm: 10, yMm: 90, wMm: 10, hMm: 5 }, 202, 92)).toMatchObject({ xMm: 10, yMm: 87 });
  });

  it('shrinks a box that is larger than the leaf', () => {
    expect(clampBox({ xMm: 5, yMm: 5, wMm: 300, hMm: 5 }, 202, 92)).toMatchObject({ xMm: 0, wMm: 202 });
  });
});
