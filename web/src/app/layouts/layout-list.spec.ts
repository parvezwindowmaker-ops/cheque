import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { defaultFields, defaultSettings, type Layout } from '@chequeleaf/shared';
import { LayoutList } from './layout-list';

const layout = (over: Partial<Layout> = {}): Layout => ({
  id: 1, name: 'Standard cheque', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), design: 'standard', hasFrontImage: false, hasBackImage: false, ...over,
});

describe('LayoutList', () => {
  let fixture: ComponentFixture<LayoutList>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  async function open(layouts: Layout[]): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LayoutList);
    fixture.detectChanges();
    server.expectOne('/api/layouts').flush(layouts);
    server.expectOne('/api/settings').flush({ ...defaultSettings('Test Traders'), payeeStart: '##' });
    await settle();
  }

  function typeName(value: string): void {
    const box = el().querySelector<HTMLInputElement>('[data-test="new-name"]')!;
    box.value = value;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

  it('adds a layout when the Add layout button is clicked, and opens it', async () => {
    await open([]);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    typeName('  HDFC current account ');
    await settle();

    el().querySelector<HTMLButtonElement>('[data-test="add-layout"]')!.click();
    await settle();

    const request = server.expectOne({ method: 'POST', url: '/api/layouts' });
    expect(request.request.body).toEqual({ name: 'HDFC current account' });
    request.flush(layout({ id: 7, name: 'HDFC current account' }));
    await settle();
    expect(navigate).toHaveBeenCalledWith(['/layouts', 7]);
  });

  it('keeps the browser from reloading the page when the form is submitted', async () => {
    await open([]);
    typeName('HDFC');
    await settle();
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    el().querySelector('form')!.dispatchEvent(submit);
    await settle();
    expect(submit.defaultPrevented).toBe(true);
    server.expectOne({ method: 'POST', url: '/api/layouts' }).flush(layout({ id: 2, name: 'HDFC' }));
  });

  it('shows each layout with a preview of where the details will print', async () => {
    await open([layout(), layout({ id: 2, name: 'HDFC', isDefault: false })]);
    const rows = Array.from(el().querySelectorAll<HTMLElement>('tbody tr'));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector('cl-cheque-canvas')).not.toBeNull();
      expect(row.querySelector('[data-test="preview"]')!.textContent).toContain('##Sample Party Name Pvt Ltd');
    }
  });

  it('shows the cheque picture in the preview once one is uploaded', async () => {
    await open([layout(), layout({ id: 2, name: 'HDFC', isDefault: false, hasFrontImage: true })]);
    const rows = Array.from(el().querySelectorAll<HTMLElement>('tbody tr'));
    expect(rows[0].querySelector('img')).toBeNull();
    expect(rows[1].querySelector('img')!.getAttribute('src')).toContain('/api/layouts/2/image/front');
    // Without a picture, the preview shows the printed lines of the leaf instead.
    expect(rows[0].querySelector('[data-test="design"]')).not.toBeNull();
    expect(rows[1].querySelector('[data-test="design"]')).toBeNull();
  });

  it('still lists the layouts when the settings cannot be read', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LayoutList);
    fixture.detectChanges();
    server.expectOne('/api/layouts').flush([layout()]);
    server.expectOne('/api/settings').flush({ error: { code: 'server_error', message: 'x' } }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelectorAll('tbody tr')).toHaveLength(1);
    expect(el().querySelector('[data-test="preview"]')!.textContent).toContain('Sample Party Name');
  });

  function pick(template: string): void {
    const select = el().querySelector<HTMLSelectElement>('[data-test="template"]')!;
    select.value = template;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const nameBox = () => el().querySelector<HTMLInputElement>('[data-test="new-name"]')!;
  const note = () => el().querySelector('[data-test="template-note"]')!.textContent!.trim();

  it('offers the standard positions and the measured bank leaves to start from', async () => {
    await open([]);
    const options = Array.from(el().querySelectorAll<HTMLOptionElement>('[data-test="template"] option'));
    expect(options.map((o) => o.value)).toEqual(['standard', 'sbi', 'hdfc', 'icici']);
    expect(el().querySelector<HTMLSelectElement>('[data-test="template"]')!.value).toBe('standard');
    expect(note()).toContain('standard 202 × 92 mm leaf');
  });

  it('starts a layout from a bank leaf, named after the bank, and says to test print first', async () => {
    await open([]);
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    pick('sbi');
    await settle();
    expect(nameBox().value).toBe('State Bank of India (SBI)');
    expect(note()).toContain('test print');

    el().querySelector<HTMLButtonElement>('[data-test="add-layout"]')!.click();
    await settle();
    const request = server.expectOne({ method: 'POST', url: '/api/layouts' });
    expect(request.request.body).toEqual({ name: 'State Bank of India (SBI)', template: 'sbi' });
    request.flush(layout({ id: 3, name: 'State Bank of India (SBI)' }));
    await settle();
  });

  it('keeps a name the user typed when a bank is picked', async () => {
    await open([]);
    typeName('Office HDFC account');
    pick('hdfc');
    await settle();
    expect(nameBox().value).toBe('Office HDFC account');
  });

  it('follows the bank picked while the name is still the one it filled in, and clears it for the standard', async () => {
    await open([]);
    pick('hdfc');
    await settle();
    expect(nameBox().value).toBe('HDFC Bank');
    pick('icici');
    await settle();
    expect(nameBox().value).toBe('ICICI Bank');
    pick('standard');
    await settle();
    expect(nameBox().value).toBe('');
  });

  it('does not send an empty name', async () => {
    await open([]);
    typeName('   ');
    await settle();
    expect(el().querySelector<HTMLButtonElement>('[data-test="add-layout"]')!.disabled).toBe(true);
    server.expectNone({ method: 'POST', url: '/api/layouts' });
  });
});
