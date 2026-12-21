import { DOCUMENT } from '@angular/common';
import { ApplicationRef, Injectable, inject, signal } from '@angular/core';
import type { PrintItem } from '@chequeleaf/shared';

/** One sheet sent to the printer. It carries text and positions only, never the cheque picture. */
export interface PrintPage {
  widthMm: number;
  heightMm: number;
  font: string;
  items: PrintItem[];
  outlines: boolean;
}

@Injectable({ providedIn: 'root' })
export class PrintService {
  private readonly doc = inject(DOCUMENT);
  private readonly appRef = inject(ApplicationRef);

  /** What the print sheet is showing. Empty except while the print dialog is open. */
  readonly pages = signal<PrintPage[]>([]);

  /** Opens the browser's print dialog for these pages and resolves when it closes. */
  print(pages: PrintPage[]): Promise<void> {
    if (pages.length === 0) return Promise.resolve();
    const win = this.doc.defaultView;
    if (!win) return Promise.resolve();

    this.pages.set(pages);
    this.setPageSize(pages[0].widthMm, pages[0].heightMm);
    this.doc.body.classList.add('printing-cheque');
    this.appRef.tick(); // the sheet must be on the page before the dialog reads it

    return new Promise((resolve) => {
      let done = false;
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
      const mql = typeof win.matchMedia === 'function' ? win.matchMedia('print') : null;
      const onMediaChange = (e: MediaQueryListEvent) => {
        if (!e.matches) finish();
      };
      const finish = () => {
        if (done) return;
        done = true;
        if (fallbackTimer !== null) clearTimeout(fallbackTimer);
        win.removeEventListener('afterprint', finish);
        win.removeEventListener('focus', finish);
        mql?.removeEventListener?.('change', onMediaChange);
        this.doc.body.classList.remove('printing-cheque');
        // The leaf-sized page rule must not stay behind, or a report printed next would come out cheque-sized.
        this.doc.getElementById('cl-page')?.remove();
        this.pages.set([]);
        resolve();
      };
      win.addEventListener('afterprint', finish);
      mql?.addEventListener?.('change', onMediaChange);
      win.print();
      // Some Windows printer drivers / Chromium flows do not fire `afterprint` when the modal print dialog closes.
      if (!done) {
        win.addEventListener('focus', finish);
        fallbackTimer = setTimeout(finish, 300);
      }
    });
  }

  private setPageSize(widthMm: number, heightMm: number): void {
    let style = this.doc.getElementById('cl-page');
    if (!style) {
      style = this.doc.createElement('style');
      style.id = 'cl-page';
      this.doc.head.appendChild(style);
    }
    style.textContent = `@page { size: ${widthMm}mm ${heightMm}mm; margin: 0 }`;
  }
}
