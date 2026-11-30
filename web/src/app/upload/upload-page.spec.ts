import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { ChequeInput, ImportPreview, ImportRow } from '@chequeleaf/shared';
import { errorText } from './import-errors';
import { UploadPage } from './upload-page';

const input = (partyName: string): ChequeInput => ({
  date: '2026-11-30', partyName, amountPaise: 50000, chequeNo: '', crossing: 'ac_payee', purpose: '', isRtgs: false, billNo: '',
  beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' }, layoutId: null,
});
const good = (rowNumber: number, name: string): ImportRow =>
  ({ rowNumber, raw: { name, amount: '500', date: '', chequeNo: '' }, input: input(name), errors: [] });
const bad = (rowNumber: number): ImportRow =>
  ({ rowNumber, raw: { name: 'Manoj Singh', amount: 'ten', date: '', chequeNo: '' }, input: null, errors: ['bad_amount'] });
const preview = (rows: ImportRow[]): ImportPreview => {
  const validCount = rows.filter((r) => r.input).length;
  return { fileName: 'january.csv', rows, validCount, errorCount: rows.length - validCount };
};

describe('UploadPage', () => {
  let fixture: ComponentFixture<UploadPage>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(UploadPage);
    fixture.detectChanges();
    server.expectOne('/api/layouts').flush([{ id: 4, name: 'HDFC', isDefault: true }]);
    server.expectOne('/api/imports').flush([]);
    await settle();
  });

  /** Chooses a file, as the user would with the file picker. */
  async function choose(name = 'january.csv') {
    const picker = el().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['Name,Amount'], name)] });
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    return server.expectOne({ method: 'POST', url: '/api/imports/preview' });
  }

  it('shows every row and marks the ones with problems', async () => {
    (await choose()).flush(preview([good(2, 'Rajesh Collection'), good(3, 'HP Power'), bad(4)]));
    await settle();
    const rows = Array.from(el().querySelectorAll<HTMLElement>('[data-test="preview"] tbody tr'));
    expect(rows).toHaveLength(3);
    expect(rows[2].classList.contains('has-error')).toBe(true);
    expect(rows[2].textContent).toContain('Amount is not valid');
    expect(rows[0].classList.contains('has-error')).toBe(false);
    expect(el().querySelector('[data-test="summary"]')!.textContent).toContain('2 rows will be added, 1 will be skipped');
  });

  it('adds only the good rows, with the chosen layout, then shows them in the register', async () => {
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    (await choose()).flush(preview([good(2, 'Rajesh Collection'), good(3, 'HP Power'), bad(4)]));
    await settle();
    const layout = el().querySelector<HTMLSelectElement>('[data-test="layout"]')!;
    layout.value = '4';
    layout.dispatchEvent(new Event('change', { bubbles: true }));
    el().querySelector<HTMLButtonElement>('[data-test="add"]')!.click();
    await settle();
    const req = server.expectOne({ method: 'POST', url: '/api/imports' });
    expect(req.request.body.fileName).toBe('january.csv');
    expect(req.request.body.layoutId).toBe(4);
    expect(req.request.body.rows.map((r: ChequeInput) => r.partyName)).toEqual(['Rajesh Collection', 'HP Power']);
    req.flush({ importId: 12, added: 2 }, { status: 201, statusText: 'Created' });
    await settle();
    expect(navigate).toHaveBeenCalledWith(['/register'], { queryParams: { importId: 12 } });
  });

  it('has nothing to add when every row has a problem', async () => {
    (await choose()).flush(preview([bad(2)]));
    await settle();
    expect(el().querySelector<HTMLButtonElement>('[data-test="add"]')!.disabled).toBe(true);
  });

  it('explains a file the server cannot use', async () => {
    (await choose()).flush(
      { error: { code: 'missing_columns', message: 'The file needs a Name column and an Amount column in its first row.' } },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();
    expect(el().textContent).toContain('The file needs a Name column and an Amount column');
    expect(el().querySelector('[data-test="preview"]')).toBeNull();
  });
});

describe('errorText', () => {
  it('puts every problem in plain words', () => {
    expect(errorText('missing_name')).toBe('Name is missing');
    expect(errorText('bad_amount')).toBe('Amount is not valid');
    expect(errorText('bad_date')).toBe('Date could not be read');
    expect(errorText('bad_cheque_no')).toBe('Cheque number must be six digits');
    expect(errorText('bad_crossing')).toBe('Cheque type must be A/c Payee or No');
    expect(errorText('bad_account_type')).toBe('A/c type is not one of Saving, Current, OD, CC, Loan');
    expect(errorText('too_long')).toBe('Some text is too long for the register');
  });
});
