export const MIN_PAISE = 100;
export const MAX_PAISE = 999999999999;

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
  'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function inRange(paise: number): boolean {
  return Number.isSafeInteger(paise) && paise >= MIN_PAISE && paise <= MAX_PAISE;
}

/** Reads what a person typed, or a spreadsheet number, as whole paise. Null when it is not a usable amount. */
export function parseAmountToPaise(input: string | number): number | null {
  let paise: number;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    // A spreadsheet shows 1.005 as 1.01, but in binary 1.005 * 100 is 100.49999999999999.
    // Trimming to 15 significant digits first (the precision a spreadsheet keeps) gives the amount the user saw.
    paise = Math.round(Number((input * 100).toPrecision(15)));
  } else {
    const cleaned = input.replace(/[₹,\s]/g, '');
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
    if (!m) return null;
    paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  }
  return inRange(paise) ? paise : null;
}

/** Indian grouping: the last three digits, then pairs. Paise are shown only when not zero. */
export function formatFigures(paise: number): string {
  const rupees = Math.floor(paise / 100).toString();
  const rest = paise % 100;
  const head = rupees.slice(0, -3);
  const tail = rupees.slice(-3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${tail}` : tail;
  return rest === 0 ? grouped : `${grouped}.${rest.toString().padStart(2, '0')}`;
}

function below100(n: number): string[] {
  if (n === 0) return [];
  if (n < 20) return [ONES[n]];
  const out = [TENS[Math.floor(n / 10)]];
  if (n % 10) out.push(ONES[n % 10]);
  return out;
}

function below1000(n: number): string[] {
  const out: string[] = [];
  if (n >= 100) out.push(ONES[Math.floor(n / 100)], 'Hundred');
  out.push(...below100(n % 100));
  return out;
}

/** Amount in words without the word "Rupees", ending in "Only". */
export function amountToWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const rest = paise % 100;
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor(rupees / 100000) % 100;
  const thousand = Math.floor(rupees / 1000) % 100;
  const hundreds = rupees % 1000;

  const words: string[] = [];
  if (crore) words.push(...below1000(crore), 'Crore');
  if (lakh) words.push(...below100(lakh), 'Lakh');
  if (thousand) words.push(...below100(thousand), 'Thousand');
  words.push(...below1000(hundreds));
  if (rest) words.push('And', ...below100(rest), 'Paise');
  words.push('Only');
  return words.join(' ');
}
