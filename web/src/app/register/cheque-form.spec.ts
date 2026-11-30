import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Cheque } from '@chequeleaf/shared';
import { ChequeForm, type SavedCheque } from './cheque-form';
import { todayIso } from './today';

const beneficiary = { name: 'HP Power', accountNo: '50100012345678', accountType: 'Current', bankName: 'HDFC Bank', ifsc: 'HDFC0001234', mobile: '9000000000' };

describe('ChequeForm', () => {
  let fixture: ComponentFixture<ChequeForm>;
  let server: HttpTestingController;
  const saved: SavedCheque[] = [];
  const el = () => fixture.nativeElement as HTMLElement;
  const find = <T extends HTMLElement = HTMLInputElement>(name: string) => el().querySelector<T>(`[data-test="${name}"]`);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const type = async (name: string, value: string) => {
    const box = find(name)!;
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const click = async (name: string) => {
    find<HTMLElement>(name)!.click();
    await settle();
  };
  const answerParties = (list: unknown[] = []) =>
    server.match((r) => r.url === '/api/parties').forEach((r) => r.flush(list));
  const echo = (body: Record<string, unknown>, duplicateChequeNo = false) => ({
    cheque: { ...body, id: 9, status: 'not_printed', printedAt: null, importId: null } as unknown as Cheque,
    duplicateChequeNo,
  });

  beforeEach(async () => {
    saved.length = 0;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ChequeForm);
    fixture.componentInstance.saved.subscribe((s) => saved.push(s));
    fixture.detectChanges();
    server.expectOne('/api/cheques/purposes').flush(['Rent']);
    await settle();
  });

  it('starts on today with an A/c Payee crossing', () => {
    expect(find('date')!.value).toBe(todayIso());
    expect(find<HTMLSelectElement>('crossing')!.value).toBe('ac_payee');
  });

  it('shows the amount in words as it is typed', async () => {
    await type('amount', '1054908');
    expect(find<HTMLElement>('amount-words')!.textContent).toContain('Ten Lakh Fifty Four Thousand Nine Hundred Eight Only');
    expect(find<HTMLElement>('amount-words')!.textContent).toContain('10,54,908');
  });

  it('rejects an amount under one rupee', async () => {
    await type('party', 'HP Power');
    answerParties();
    await type('amount', '0.50');
    find('amount')!.dispatchEvent(new Event('blur'));
    await settle();
    expect(find<HTMLElement>('amount-problem')!.textContent).toContain('Enter an amount from ₹1 to ₹9,99,99,99,999.99');
    expect(find<HTMLButtonElement>('save')!.disabled).toBe(true);
  });

  it('asks for beneficiary details only on an RTGS/NEFT cheque', async () => {
    expect(find('ben-ifsc')).toBeNull();
    expect(find('bill-no')).toBeNull();
    await click('rtgs');
    expect(find('ben-ifsc')).not.toBeNull();
    expect(find('bill-no')).not.toBeNull();
  });

  it('fills the beneficiary details of a known party', async () => {
    await type('party', 'HP');
    answerParties([{ id: 3, name: 'HP Power', beneficiary }]);
    await settle();
    // Picking a suggestion makes the browser fire "input" and then "change".
    await type('party', 'HP Power');
    find('party')!.dispatchEvent(new Event('change', { bubbles: true }));
    answerParties([{ id: 3, name: 'HP Power', beneficiary }]);
    await settle();
    await click('rtgs');
    expect(find('ben-ifsc')!.value).toBe('HDFC0001234');
    expect(find('ben-account')!.value).toBe('50100012345678');
  });

  it('sends whole paise and tidy text when saving', async () => {
    await type('party', '  HP Power  ');
    answerParties();
    await type('amount', '10,54,908.50');
    await type('cheque-no', '124578');
    await click('save');
    const req = server.expectOne({ method: 'POST', url: '/api/cheques' });
    expect(req.request.body).toMatchObject({
      partyName: 'HP Power', amountPaise: 105490850, chequeNo: '124578', crossing: 'ac_payee', isRtgs: false, layoutId: null,
      date: todayIso(),
    });
    req.flush(echo(req.request.body), { status: 201, statusText: 'Created' });
    await settle();
    expect(saved).toHaveLength(1);
    expect(saved[0].keepOpen).toBe(false);
  });

  it('warns when the cheque number is already in the register', async () => {
    await type('party', 'HP Power');
    answerParties();
    await type('amount', '500');
    await type('cheque-no', '124578');
    await click('save-more');
    const req = server.expectOne({ method: 'POST', url: '/api/cheques' });
    req.flush(echo(req.request.body, true), { status: 201, statusText: 'Created' });
    await settle();
    expect(find<HTMLElement>('notice')!.textContent).toContain('Cheque number 124578 is already in the register');
  });

  it('keeps the form open for the next cheque with the same date', async () => {
    await type('date', '2026-03-15');
    await type('party', 'HP Power');
    answerParties();
    await type('amount', '500');
    await type('cheque-no', '124578');
    await type('purpose', 'Rent');
    await click('save-more');
    const req = server.expectOne({ method: 'POST', url: '/api/cheques' });
    req.flush(echo(req.request.body), { status: 201, statusText: 'Created' });
    await settle();
    expect(saved[0].keepOpen).toBe(true);
    expect(find('date')!.value).toBe('2026-03-15');
    expect(find('party')!.value).toBe('');
    expect(find('amount')!.value).toBe('');
    expect(find('cheque-no')!.value).toBe('');
    expect(find('purpose')!.value).toBe('');
  });
});
