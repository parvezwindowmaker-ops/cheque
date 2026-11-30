import type { Cheque, Layout } from '@chequeleaf/shared';

/** The layout a cheque prints with: its own if it still exists, otherwise the account's default. */
export function resolveLayout(cheque: Cheque, layouts: Layout[]): Layout | null {
  return layouts.find((l) => l.id === cheque.layoutId)
    ?? layouts.find((l) => l.isDefault)
    ?? layouts[0]
    ?? null;
}

/** The order leaves come out of a cheque book: by cheque number, with unnumbered cheques last. */
export function batchOrder(cheques: Cheque[]): Cheque[] {
  return [...cheques].sort((a, b) => {
    if (a.chequeNo === '' || b.chequeNo === '') {
      if (a.chequeNo !== b.chequeNo) return a.chequeNo === '' ? 1 : -1;
      return a.id - b.id;
    }
    return a.chequeNo.localeCompare(b.chequeNo) || a.id - b.id;
  });
}

export function canPrintBack(cheque: Cheque, layout: Layout): boolean {
  return cheque.isRtgs && layout.hasBackImage;
}

/** The first cheque below `afterId` in the list that is still waiting to be printed. */
export function nextUnprinted(list: Cheque[], afterId: number): Cheque | null {
  const from = list.findIndex((c) => c.id === afterId);
  return list.slice(from + 1).find((c) => c.status === 'not_printed') ?? null;
}
