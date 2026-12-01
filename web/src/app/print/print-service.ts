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
      const finish = () => {
        win.removeEventListener('afterprint', finish);
        this.doc.body.classList.remove('printing-cheque');
        // The leaf-sized page rule must not stay behind, or a report printed next would come out cheque-sized.
        this.doc.getElementById('cl-page')?.remove();
        this.pages.set([]);
        resolve();
      };
      win.addEventListener('afterprint', finish);
      win.print();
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
