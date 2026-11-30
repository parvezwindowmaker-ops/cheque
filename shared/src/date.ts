const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtcDay(isoDate: string): number | null {
  const m = ISO.exec(isoDate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return Math.round(t / 86400000);
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidIsoDate(s: string): boolean {
  return toUtcDay(s) !== null;
}

/** The eight digits printed in the cheque's date boxes: DDMMYYYY. */
export function dateDigits(isoDate: string): string[] {
  const [y, m, d] = isoDate.split('-');
  return `${d}${m}${y}`.split('');
}

export function postDated(isoDate: string, todayIso: string): { label: '' | 'Today' | 'Post-dated'; daysLeft: number | null } {
  const day = toUtcDay(isoDate);
  const today = toUtcDay(todayIso);
  if (day === null || today === null || day < today) return { label: '', daysLeft: null };
  if (day === today) return { label: 'Today', daysLeft: 0 };
  return { label: 'Post-dated', daysLeft: day - today };
}
