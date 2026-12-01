import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultFields, defaultSettings, type Cheque, type Layout } from '@chequeleaf/shared';
import { PrintPage, PrintService } from './print-service';
import { PrintScreen } from './print-screen';

const cheque = (over: Partial<Cheque>): Cheque => ({
  id: 1, date: '2026-01-05', partyName: 'HP Power', amountPaise: 50000, chequeNo: '', crossing: 'ac_payee', purpose: '',
  isRtgs: false, billNo: '', beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' },
  layoutId: null, status: 'not_printed', printedAt: null, importId: null, ...over,
});
const layout = (over: Partial<Layout> = {}): Layout => ({
  id: 1, name: 'HDFC', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), hasFrontImage: true, hasBackImage: false, ...over,
});
const three = () => [
  cheque({ id: 5, partyName: 'Rajesh Collection', chequeNo: '000300' }),
  cheque({ id: 7, partyName: 'Manoj Singh', chequeNo: '000100' }),
  cheque({ id: 9, partyName: 'Ranjan Singh', chequeNo: '' }),
];

describe('PrintScreen', () => {
  let fixture: ComponentFixture<PrintScreen>;
  let server: HttpTestingController;
  const printed: PrintPage[][] = [];
  const el = () => fixture.nativeElement as HTMLElement;
  const find = <T extends HTMLElement = HTMLButtonElement>(name: string) => el().querySelector<T>(`[data-test="${name}"]`);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const click = async (target: HTMLElement | null) => {
    target!.click();
    await settle();
  };
  const entry = (id: number) => el().querySelector<HTMLElement>(`.entry[data-id="${id}"]`);
  const tick = (id: number) => el().querySelector<HTMLInputElement>(`input[data-tick="${id}"]`);
  const previewText = () => Array.from(el().querySelectorAll('.preview .item')).map((n) => n.textContent?.trim());
  const answerList = (items: Cheque[]) =>
    server.expectOne((r) => r.url === '/api/cheques').flush({ items, total: items.length });

  async function open(opts: { cheques?: Cheque[]; layouts?: Layout[]; id?: string } = {}): Promise<void> {
    printed.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PrintService, useValue: { print: (pages: PrintPage[]) => { printed.push(pages); return Promise.resolve(); } } },
      ],
    });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(PrintScreen);
    if (opts.id) fixture.componentRef.setInput('id', opts.id);
    fixture.detectChanges();
    server.expectOne('/api/layouts').flush(opts.layouts ?? [layout()]);
    server.expectOne('/api/settings').flush(defaultSettings('Acme'));
    answerList(opts.cheques ?? three());
    await settle();
  }

  it('shows the first cheque, and another when it is selected', async () => {
    await open();
    expect(previewText()).toContain('**Rajesh Collection**');
    await click(entry(7));
    expect(previewText()).toContain('**Manoj Singh**');
    expect(previewText()).not.toContain('**Rajesh Collection**');
    expect(entry(7)!.getAttribute('aria-current')).toBe('true');
  });

  it('opens on the cheque named in the address', async () => {
    await open({ id: '7' });
    expect(entry(7)!.getAttribute('aria-current')).toBe('true');
    expect(previewText()).toContain('**Manoj Singh**');
  });

  it('steps through the list with Next and Previous', async () => {
    await open();
    await click(find('next'));
    expect(previewText()).toContain('**Manoj Singh**');
    await click(find('previous'));
    expect(previewText()).toContain('**Rajesh Collection**');
  });

  it('refuses to print when the amount in words does not fit', async () => {
    const tight = layout();
    tight.front.find((f) => f.key === 'words1')!.wMm = 5;
    tight.front.find((f) => f.key === 'words2')!.enabled = false;
    await open({ layouts: [tight] });
    expect(find('print')!.disabled).toBe(true);
    expect(el().textContent).toContain('Amount in words does not fit. Reduce its font size in the layout.');
  });

  it('only warns when the payee name is too long', async () => {
    await open({ cheques: [cheque({ id: 5, partyName: 'A'.repeat(118) })] });
    expect(find('print')!.disabled).toBe(false);
    expect(el().textContent).toContain('Payee name may run past its box.');
  });

  it('asks for a layout when there is none', async () => {
    await open({ layouts: [] });
    expect(find('print')!.disabled).toBe(true);
    expect(el().textContent).toContain('Create a cheque layout first');
  });

  it('previews on a plain leaf when the layout has no picture', async () => {
    await open({ layouts: [layout({ hasFrontImage: false })] });
    expect(el().querySelector('.preview img')).toBeNull();
    expect(previewText()).toContain('**Rajesh Collection**');
    expect(find('print')!.disabled).toBe(false);
  });

  it('prints the details only, never the picture', async () => {
    await open();
    await click(find('print'));
    expect(printed).toHaveLength(1);
    expect(printed[0]).toHaveLength(1);
    const page = printed[0][0];
    expect(page).toMatchObject({ widthMm: 202, heightMm: 92, outlines: false });
    expect(page.items.find((i) => i.key === 'payee')?.text).toBe('**Rajesh Collection**');
    expect(Object.keys(page).sort()).toEqual(['font', 'heightMm', 'items', 'outlines', 'widthMm']);
  });

  it('previews on the boxes and applies the fine adjustment only to the paper', async () => {
    await open({ layouts: [layout({ offsetXMm: 2, offsetYMm: 1 })] });
    const payee = Array.from(el().querySelectorAll<HTMLElement>('.preview .item')).find((n) => n.textContent?.includes('Rajesh'))!;
    expect(payee.style.getPropertyValue('--x')).toBe('22');
    expect(payee.style.getPropertyValue('--y')).toBe('20');
    await click(find('print'));
    expect(printed[0][0].items.find((i) => i.key === 'payee')).toMatchObject({ xMm: 24, yMm: 21 });
  });

  it('marks the cheque printed on Yes and moves to the next one', async () => {
    await open();
    await click(find('print'));
    await click(find('yes'));
    const req = server.expectOne({ method: 'POST', url: '/api/cheques/printed' });
    expect(req.request.body).toEqual({ ids: [5] });
    req.flush([cheque({ id: 5, status: 'printed', printedAt: '2026-11-30T10:00:00.000Z' })]);
    await settle();
    answerList(three().slice(1));
    await settle();
    expect(entry(7)!.getAttribute('aria-current')).toBe('true');
    expect(find('yes')).toBeNull();
  });

  it('changes nothing on No', async () => {
    await open();
    await click(find('print'));
    await click(find('no'));
    server.expectNone('/api/cheques/printed');
    expect(entry(5)!.getAttribute('aria-current')).toBe('true');
    expect(find('yes')).toBeNull();
  });

  it('prints ticked cheques in cheque-number order and marks them all', async () => {
    await open();
    for (const id of [5, 7, 9]) await click(tick(id));
    expect(find('print-selected')!.textContent).toContain('Print selected (3)');
    await click(find('print-selected'));
    expect(printed[0].map((p) => p.items.find((i) => i.key === 'payee')?.text))
      .toEqual(['**Manoj Singh**', '**Rajesh Collection**', '**Ranjan Singh**']);
    await click(find('yes'));
    const req = server.expectOne({ method: 'POST', url: '/api/cheques/printed' });
    expect(req.request.body).toEqual({ ids: [7, 5, 9] });
    req.flush([]);
    await settle();
    answerList([]);
    await settle();
  });

  it('will not mix layouts in one batch', async () => {
    const cheques = three();
    cheques[1].layoutId = 2;
    await open({ cheques, layouts: [layout(), layout({ id: 2, name: 'SBI', isDefault: false })] });
    await click(tick(5));
    await click(tick(7));
    expect(el().textContent).toContain('Select cheques that use the same layout');
    expect(find('print-selected')!.disabled).toBe(true);
  });

  it('offers the back side for an RTGS cheque on a layout with one', async () => {
    const beneficiary = { name: 'HP Power', accountNo: '501', accountType: 'Current' as const, bankName: 'HDFC', ifsc: 'HDFC0001234', mobile: '' };
    await open({ cheques: [cheque({ id: 5, isRtgs: true, beneficiary })], layouts: [layout({ hasBackImage: true })] });
    expect(previewText()).toContain('**Yourself**');
    await click(find('print-back'));
    expect(printed[0][0].items.map((i) => i.key)).toContain('benIfsc');
    expect(find('yes')).toBeNull();
  });
});
