export interface BoxMm {
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
}

/** Converts a distance on screen to millimetres on the leaf, rounded to the nearest half millimetre. */
export function snapMm(px: number, pxPerMm: number): number {
  return Math.round((px / pxPerMm) * 2) / 2;
}

/** Shrinks and moves a box so that all of it lies on the leaf. */
export function clampBox<T extends BoxMm>(box: T, widthMm: number, heightMm: number): T {
  const wMm = Math.min(box.wMm, widthMm);
  const hMm = Math.min(box.hMm, heightMm);
  return {
    ...box,
    wMm,
    hMm,
    xMm: Math.min(Math.max(box.xMm, 0), widthMm - wMm),
    yMm: Math.min(Math.max(box.yMm, 0), heightMm - hMm),
  };
}
