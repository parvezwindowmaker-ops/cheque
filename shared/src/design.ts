/**
 * A cheque leaf's printed design, drawn behind the fields on screen so the owner can see where each detail lands
 * before uploading a picture of their own cheque. Plain lines, boxes and the usual printed words only: no bank's
 * artwork. It is a guide for the screen and never printed.
 */
export type DesignMark =
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; dashed?: boolean }
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'text'; x: number; y: number; text: string; sizeMm: number; anchor: 'start' | 'middle' | 'end' };

export interface ChequeDesign {
  key: string;
  name: string;
  widthMm: number;
  heightMm: number;
  marks: DesignMark[];
}

/** The design key of a layout that shows a plain leaf. */
export const NO_DESIGN = 'none';

/** Where the printed lines and boxes of one leaf are, in millimetres from its top left corner. */
export interface PrintedLines {
  /** Height of the pay line, and where it starts (just after the word "Pay"). */
  pay: { y: number; x: number };
  /** The two lines for the amount in words. The first starts after the word "Rupees". */
  words: [{ y: number; x: number }, { y: number; x: number }];
  /** The box for the amount in figures; the ₹ sign has its own cell, ending at `cellEnd`. */
  amount: { x1: number; y1: number; x2: number; y2: number; cellEnd: number };
  /** The first of the eight date boxes, the distance from one box to the next, and their height. */
  date: { x: number; y: number; pitch: number; h: number };
}

const DATE_LETTERS = ['D', 'D', 'M', 'M', 'Y', 'Y', 'Y', 'Y'];
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The marks of a 202 x 92 mm leaf (CTS-2010) with its lines at the given places. The bank's name, the account
 * number box, the signature line and the MICR band sit where they usually do on such a leaf.
 */
export function designMarks(p: PrintedLines, widthMm: number, heightMm: number): DesignMark[] {
  const right = widthMm - 5;
  const micrTop = round2(heightMm - 15.9); // the MICR band is the bottom 5/8 inch of the leaf
  const { amount, date } = p;
  // The first words line runs above the figures box when it is level with the box's top, and stops before it otherwise.
  const words1End = p.words[0].y <= amount.y1 + 1 ? amount.x2 : amount.x1 - 1.5;
  const marks: DesignMark[] = [
    { kind: 'text', x: 10, y: 8, text: 'Bank name, branch and IFSC', sizeMm: 2.6, anchor: 'start' },

    ...DATE_LETTERS.flatMap((letter, n): DesignMark[] => {
      const x = round2(date.x + n * date.pitch);
      return [
        { kind: 'rect', x, y: date.y, w: date.pitch, h: date.h },
        { kind: 'text', x: round2(x + date.pitch / 2), y: round2(date.y + date.h - 0.8), text: letter, sizeMm: 1.8, anchor: 'middle' },
      ];
    }),

    { kind: 'text', x: p.pay.x - 1, y: p.pay.y - 0.8, text: 'Pay', sizeMm: 3, anchor: 'end' },
    { kind: 'line', x1: p.pay.x, y1: p.pay.y, x2: right - 17, y2: p.pay.y },
    { kind: 'text', x: right, y: p.pay.y - 0.8, text: 'OR BEARER', sizeMm: 2.4, anchor: 'end' },

    { kind: 'text', x: p.words[0].x - 1, y: p.words[0].y - 0.8, text: 'Rupees', sizeMm: 3, anchor: 'end' },
    { kind: 'line', x1: p.words[0].x, y1: p.words[0].y, x2: words1End, y2: p.words[0].y },
    { kind: 'line', x1: p.words[1].x, y1: p.words[1].y, x2: amount.x1 - 1.5, y2: p.words[1].y },

    { kind: 'rect', x: amount.x1, y: amount.y1, w: round2(amount.x2 - amount.x1), h: round2(amount.y2 - amount.y1) },
    { kind: 'line', x1: amount.cellEnd, y1: amount.y1, x2: amount.cellEnd, y2: amount.y2 },
    {
      kind: 'text', x: round2((amount.x1 + amount.cellEnd) / 2), y: round2((amount.y1 + amount.y2) / 2 + 1.7),
      text: '₹', sizeMm: 5, anchor: 'middle',
    },

    { kind: 'rect', x: 10, y: round2(p.words[1].y + 5), w: 62, h: 6 },
    { kind: 'text', x: 11.5, y: round2(p.words[1].y + 9.1), text: 'A/c No.', sizeMm: 2.4, anchor: 'start' },

    { kind: 'line', x1: 138, y1: round2(micrTop - 8), x2: right, y2: round2(micrTop - 8) },
    { kind: 'text', x: right, y: round2(micrTop - 4.8), text: 'Please sign above', sizeMm: 2.4, anchor: 'end' },

    { kind: 'line', x1: 0, y1: micrTop, x2: widthMm, y2: micrTop, dashed: true },
    {
      kind: 'text', x: round2(widthMm / 2), y: round2(micrTop + 9), text: 'MICR band: kept clear for the bank\'s code line',
      sizeMm: 2.4, anchor: 'middle',
    },
  ];
  return marks;
}
