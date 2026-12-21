import { TestBed } from '@angular/core/testing';
import { PrintPage, PrintService } from './print-service';

describe('PrintService', () => {
  const page: PrintPage = { widthMm: 202, heightMm: 92, font: 'Arial', items: [], outlines: false };
  let service: PrintService;
  let pagesWhilePrinting = -1;
  let classWhilePrinting = false;
  let pageRuleWhilePrinting = '';

  beforeEach(() => {
    service = TestBed.inject(PrintService);
    pagesWhilePrinting = -1;
    window.print = () => {
      pagesWhilePrinting = service.pages().length;
      classWhilePrinting = document.body.classList.contains('printing-cheque');
      pageRuleWhilePrinting = document.getElementById('cl-page')?.textContent ?? '';
      window.dispatchEvent(new Event('afterprint'));
    };
  });

  it('sets the paper to the size of the cheque leaf with no margins', async () => {
    await service.print([page]);
    expect(pageRuleWhilePrinting).toContain('size: 202mm 92mm');
    expect(pageRuleWhilePrinting).toContain('margin: 0');
  });

  it('takes the leaf-sized page rule away afterwards, so a report prints on ordinary paper', async () => {
    await service.print([page]);
    expect(document.getElementById('cl-page')).toBeNull();
  });

  it('shows the pages only while the print dialog is open', async () => {
    await service.print([page, page]);
    expect(pagesWhilePrinting).toBe(2);
    expect(classWhilePrinting).toBe(true);
    expect(service.pages()).toEqual([]);
    expect(document.body.classList.contains('printing-cheque')).toBe(false);
  });

  it('does not open the print dialog for nothing', async () => {
    await service.print([]);
    expect(pagesWhilePrinting).toBe(-1);
  });

  it('still finishes and cleans up when the browser fails to fire afterprint', async () => {
    window.print = () => {
      pagesWhilePrinting = service.pages().length;
    };
    await service.print([page]);
    expect(pagesWhilePrinting).toBe(1);
    expect(service.pages()).toEqual([]);
    expect(document.body.classList.contains('printing-cheque')).toBe(false);
    expect(document.getElementById('cl-page')).toBeNull();
  });
});
