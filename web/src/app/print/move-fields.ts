import { upgradeFrontFields, type FieldBox } from '@chequeleaf/shared';
import { FIELD_LABELS } from '../layouts/field-labels';

/** Something the user can take hold of on the cheque: one detail, which may be made of more than one field. */
export interface MoveHandle {
  key: string;
  label: string;
  /** The fields that move together with this handle. */
  keys: string[];
  xMm: number;
  yMm: number;
  wMm: number;
  hMm: number;
  rotationDeg: number;
}

/**
 * Moves the named fields by the same distance. The distance is cut short where any of them would leave the leaf,
 * so fields that belong together keep their spacing.
 */
export function moveFields(
  fields: FieldBox[], keys: readonly string[], dxMm: number, dyMm: number, widthMm: number, heightMm: number,
): FieldBox[] {
  const moving = fields.filter((f) => keys.includes(f.key));
  if (moving.length === 0) return fields;
  const within = (wanted: number, low: number, high: number) => Math.min(Math.max(wanted, Math.min(low, 0)), Math.max(high, 0));
  const dx = within(dxMm, -Math.min(...moving.map((f) => f.xMm)), Math.min(...moving.map((f) => widthMm - f.xMm - f.wMm)));
  const dy = within(dyMm, -Math.min(...moving.map((f) => f.yMm)), Math.min(...moving.map((f) => heightMm - f.yMm - f.hMm)));
  const round = (n: number) => Math.round(n * 100) / 100;
  return fields.map((f) => (keys.includes(f.key) ? { ...f, xMm: round(f.xMm + dx), yMm: round(f.yMm + dy) } : f));
}

/** Resizes one field from its bottom-right corner, keeping its top-left anchored and staying inside the leaf. */
export function resizeField(
  fields: FieldBox[], key: string, dwMm: number, dhMm: number, widthMm: number, heightMm: number,
): FieldBox[] {
  const minW = Math.min(key === 'date' ? 16 : 2, widthMm);
  const round = (n: number) => Math.round(n * 100) / 100;
  return fields.map((f) => {
    if (f.key !== key) return f;
    const wMm = round(Math.min(Math.max(f.wMm + dwMm, minW), widthMm - f.xMm));
    const hMm = round(Math.min(Math.max(f.hMm + dhMm, 2), heightMm - f.yMm));
    return { ...f, wMm, hMm };
  });
}

/** The handles for one side of a layout: one handle for each enabled detail. */
export function handlesFor(fields: FieldBox[], side: 'front' | 'back'): MoveHandle[] {
  const list = side === 'front' ? upgradeFrontFields(fields) : fields;
  return list.filter((f) => f.enabled).map((f) => ({
    key: f.key,
    label: FIELD_LABELS[f.key] ?? f.key,
    keys: [f.key],
    xMm: f.xMm,
    yMm: f.yMm,
    wMm: f.wMm,
    hMm: f.hMm,
    rotationDeg: f.rotationDeg,
  }));
}
