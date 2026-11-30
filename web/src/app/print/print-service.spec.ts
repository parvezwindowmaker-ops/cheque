import { TestBed } from '@angular/core/testing';
import { PrintPage, PrintService } from './print-service';

describe('PrintService', () => {
  const page: PrintPage = { widthMm: 202, heightMm: 92, font: 'Arial', items: [], outlines: false };
  let service: PrintService;
  let pagesWhilePrinting = -1;
  let classWhilePrinting = false;

  beforeEach(() => {
    service = TestBed.inject(PrintService);
    pagesWhilePrinting = -1;
    window.print = () => {
      pagesWhilePrinting = service.pages().length;
      classWhilePrinting = document.body.classList.contains('printing-cheque');
      window.dispatchEvent(new Event('afterprint'));
    };
  });

  it('sets the paper to the size of the cheque leaf with no margins', async () => {
    await service.print([page]);
    const css = document.getElementById('cl-page')?.textContent ?? '';
    expect(css).toContain('size: 202mm 92mm');
    expect(css).toContain('margin: 0');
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
});
