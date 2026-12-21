import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Cheque } from '@chequeleaf/shared';
import { RegisterPage } from './register-page';
import { todayIso } from './today';

const cheque = (over: Partial<Cheque>): Cheque => ({
  id: 1, date: '2026-01-05', partyName: 'HP Power Pvt Ltd.', amountPaise: 105490800, chequeNo: '200494', crossing: 'ac_payee',
  purpose: 'Against Bill No. 30', isRtgs: false, billNo: '',
  beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' },
  layoutId: null, status: 'not_printed', printedAt: null, importId: null, ...over,
});
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return todayIso(d);
};

describe('RegisterPage', () => {
  let fixture: ComponentFixture<RegisterPage>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const rows = () => Array.from(el().querySelectorAll<HTMLElement>('tbody tr'));

  async function open(items: Cheque[], total = items.length): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RegisterPage);
    fixture.detectChanges();
    server.expectOne('/api/layouts').flush([]);
    server.expectOne((r) => r.url === '/api/cheques').flush({ items, total });
    await settle();
  }

  it('shows amounts with Indian grouping and the cheque status', async () => {
    await open([cheque({})]);
    expect(rows()[0].textContent).toContain('10,54,908');
    expect(rows()[0].textContent).toContain('05 Jan 2026');
    expect(rows()[0].textContent).toContain('Not printed');
  });

  it('flags cheques dated today or later', async () => {
    await open([cheque({ id: 1, date: todayIso() }), cheque({ id: 2, date: inDays(5) }), cheque({ id: 3, date: '2020-01-01' })]);
    expect(rows()[0].textContent).toContain('Today');
    expect(rows()[1].textContent).toContain('Post-dated · 5 days');
    expect(rows()[2].textContent).not.toContain('Post-dated');
  });

  it('offers delete only for cheques that were never printed', async () => {
    await open([cheque({ id: 1 }), cheque({ id: 2, status: 'printed', printedAt: '2026-01-06T10:00:00.000Z' })]);
    expect(rows()[0].querySelector('[data-test="delete"]')).not.toBeNull();
    expect(rows()[1].querySelector('[data-test="delete"]')).toBeNull();
  });

  it('says so when no cheque layout exists yet', async () => {
    await open([]);
    expect(el().textContent).toContain('Create a cheque layout');
  });

  it('opens an empty form for a new cheque after editing another', async () => {
    await open([cheque({})]);
    const button = (text: string) =>
      Array.from(el().querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === text)!;
    const box = (name: string) => el().querySelector<HTMLInputElement>(`[data-test="${name}"]`)!;
    button('Edit').click();
    await settle();
    server.expectOne('/api/cheques/purposes').flush([]);
    await settle();
    expect(box('party').value).toBe('HP Power Pvt Ltd.');

    button('New cheque').click();
    await settle();
    expect(el().querySelector('cl-cheque-form h2')!.textContent).toBe('New cheque');
    expect(box('party').value).toBe('');
    expect(box('amount').value).toBe('');
    expect(box('cheque-no').value).toBe('');
    expect(box('purpose').value).toBe('');
    expect(box('date').value).toBe(todayIso());
  });

  it('searches the register', async () => {
    await open([cheque({})]);
    const box = el().querySelector<HTMLInputElement>('[data-test="search"]')!;
    box.value = 'rajesh';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const req = server.expectOne((r) => r.url === '/api/cheques');
    expect(req.request.params.get('q')).toBe('rajesh');
    req.flush({ items: [], total: 0 });
    await settle();
    expect(el().textContent).toContain('No cheques match');
  });

  it('links Export Excel to the printed cheques workbook with active search filters', async () => {
    await open([cheque({ status: 'printed', printedAt: '2026-01-06T10:00:00.000Z' })]);
    const link = () => el().querySelector<HTMLAnchorElement>('[data-test="export-excel"]')!;
    expect(link().getAttribute('href')).toBe('/api/reports/printed-cheques.xlsx');
    const box = el().querySelector<HTMLInputElement>('[data-test="search"]')!;
    box.value = 'HP Power';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(link().getAttribute('href')).toBe('/api/reports/printed-cheques.xlsx?q=HP+Power');
  });

  it('marks a cheque as printed directly in the register grid and updates its badge to Printed', async () => {
    await open([cheque({ id: 1, status: 'not_printed', printedAt: null })]);
    expect(rows()[0].textContent).toContain('Not printed');
    el().querySelector<HTMLButtonElement>('[data-test="mark-printed"]')!.click();
    const postReq = server.expectOne({ method: 'POST', url: '/api/cheques/printed' });
    expect(postReq.request.body).toEqual({ ids: [1] });
    const updated = cheque({ id: 1, status: 'printed', printedAt: '2026-01-06T10:00:00.000Z' });
    postReq.flush([updated]);
    await settle();
    server.expectOne((r) => r.url === '/api/cheques').flush({ items: [updated], total: 1 });
    await settle();
    expect(rows()[0].textContent).toContain('Printed');
    expect(rows()[0].textContent).not.toContain('Not printed');
    expect(rows()[0].querySelector('[data-test="mark-printed"]')).toBeNull();
    expect(rows()[0].querySelector('[data-test="delete"]')).toBeNull();
  });
});
