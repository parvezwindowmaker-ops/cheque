import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultFields, defaultSettings, type Layout } from '@chequeleaf/shared';
import { PrintPage, PrintService } from '../print/print-service';
import { LayoutEditor } from './layout-editor';

const layout = (): Layout => ({
  id: 1, name: 'HDFC', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), hasFrontImage: true, hasBackImage: false,
});

describe('LayoutEditor', () => {
  let fixture: ComponentFixture<LayoutEditor>;
  let server: HttpTestingController;
  const printed: PrintPage[][] = [];
  const el = () => fixture.nativeElement as HTMLElement;
  // Lets finished requests run their follow-up code, then lets the screen redraw.
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const click = async (selector: string) => {
    el().querySelector<HTMLElement>(selector)!.click();
    await settle();
  };

  beforeEach(async () => {
    printed.length = 0;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: PrintService, useValue: { print: (pages: PrintPage[]) => { printed.push(pages); return Promise.resolve(); } } },
      ],
    });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LayoutEditor);
    fixture.componentRef.setInput('id', '1');
    fixture.detectChanges();
    server.expectOne('/api/layouts/1').flush(layout());
    server.expectOne('/api/settings').flush(defaultSettings('Acme'));
    await settle();
  });

  it('shows a box for every front field over the cheque picture', () => {
    const keys = Array.from(el().querySelectorAll<HTMLElement>('.box')).map((b) => b.dataset['key']);
    expect(keys).toEqual(['payee', 'dateFirst', 'dateLast', 'words1', 'words2', 'figures', 'crossing']);
    expect(el().querySelector('img')?.getAttribute('src')).toContain('/api/layouts/1/image/front');
  });

  it('moves the selected field half a millimetre for each arrow key and saves it', async () => {
    const box = el().querySelector<HTMLElement>('.box[data-key="payee"]')!;
    box.click();
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    await click('[data-test="save"]');
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    const payee = (req.request.body as Layout).front.find((f) => f.key === 'payee')!;
    expect(payee.xMm).toBe(22.5);
    expect(payee.yMm).toBe(20.5);
    req.flush(layout());
  });

  it('moves everything by half a millimetre with the fine adjustment', async () => {
    await click('[data-test="nudge-right"]');
    await click('[data-test="nudge-up"]');
    await click('[data-test="save"]');
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    expect(req.request.body).toMatchObject({ offsetXMm: 0.5, offsetYMm: -0.5 });
    req.flush(layout());
  });

  it('switches a field off', async () => {
    await click('.box[data-key="figures"]');
    await click('[data-test="field-enabled"]');
    await click('[data-test="save"]');
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    expect((req.request.body as Layout).front.find((f) => f.key === 'figures')!.enabled).toBe(false);
    req.flush(layout());
  });

  it('test-prints sample text with outlines and without the picture', async () => {
    await click('[data-test="test-print"]');
    expect(printed).toHaveLength(1);
    const page = printed[0][0];
    expect(page).toMatchObject({ widthMm: 202, heightMm: 92, outlines: true });
    expect(page.items.some((i) => i.key === 'payee')).toBe(true);
    expect(Object.keys(page)).not.toContain('imageUrl');
  });
});
