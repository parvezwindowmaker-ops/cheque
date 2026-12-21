import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultFields, defaultSettings, type Layout } from '@chequeleaf/shared';
import { PrintPage, PrintService } from '../print/print-service';
import { LayoutEditor } from './layout-editor';

const layout = (over: Partial<Layout> = {}): Layout => ({
  id: 1, name: 'HDFC', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), design: 'standard', hasFrontImage: true, hasBackImage: false, ...over,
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

  it('shows a box for every front field over the cheque picture, with eight cells inside the date box', () => {
    const keys = Array.from(el().querySelectorAll<HTMLElement>('.box')).map((b) => b.dataset['key']);
    expect(keys).toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
    expect(el().querySelectorAll('.box[data-key="date"] .date-cells span')).toHaveLength(8);
    expect(el().querySelector('img')?.getAttribute('src')).toContain('/api/layouts/1/image/front');
  });

  it('keeps the box names out of the way of the picture until asked for', async () => {
    const stage = el().querySelector<HTMLElement>('.stage')!;
    expect(stage.classList.contains('names')).toBe(false);
    const names = el().querySelector<HTMLInputElement>('[data-test="show-names"]')!;
    names.checked = true;
    names.dispatchEvent(new Event('change'));
    await settle();
    expect(stage.classList.contains('names')).toBe(true);
    // Each box still carries its name for whoever points at it or selects it.
    expect(el().querySelector('.box[data-key="payee"] .tag')!.textContent).toBe('Payee name');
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

  describe('dragging with the mouse', () => {
    const pointer = (type: string, x: number, y: number): MouseEvent => {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperty(event, 'pointerId', { value: 7 });
      return event;
    };
    const payeeBox = () => el().querySelector<HTMLElement>('.box[data-key="payee"]')!;
    const stage = () => el().querySelector<HTMLElement>('.stage')!;
    const savedPayee = async () => {
      await click('[data-test="save"]');
      const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
      const payee = (req.request.body as Layout).front.find((f) => f.key === 'payee')!;
      req.flush(layout());
      return payee;
    };

    it('moves a field by the distance it is dragged', async () => {
      // One millimetre is 4.26 pixels on screen for a 202 mm leaf.
      payeeBox().dispatchEvent(pointer('pointerdown', 100, 100));
      stage().dispatchEvent(pointer('pointermove', 142.6, 121.3));
      stage().dispatchEvent(pointer('pointerup', 142.6, 121.3));
      await settle();
      const payee = await savedPayee();
      expect(payee.xMm).toBe(32);
      expect(payee.yMm).toBe(25);
    });

    it('keeps hold of the pointer, so the drag still ends when the button is released outside the cheque', () => {
      const capture = vi.fn();
      const box = payeeBox();
      box.setPointerCapture = capture;
      box.dispatchEvent(pointer('pointerdown', 100, 100));
      expect(capture).toHaveBeenCalledWith(7);
    });

    it('keeps hold of the pointer while resizing by the corner', () => {
      const capture = vi.fn();
      const grip = payeeBox().querySelector<HTMLElement>('.grip')!;
      grip.setPointerCapture = capture;
      grip.dispatchEvent(pointer('pointerdown', 100, 100));
      expect(capture).toHaveBeenCalledWith(7);
    });

    it('stops moving the field once the pointer is lost', async () => {
      payeeBox().dispatchEvent(pointer('pointerdown', 100, 100));
      payeeBox().dispatchEvent(pointer('lostpointercapture', 100, 100));
      stage().dispatchEvent(pointer('pointermove', 142.6, 121.3));
      await settle();
      const payee = await savedPayee();
      expect(payee.xMm).toBe(22);
      expect(payee.yMm).toBe(20);
    });

    it('resizes the date strip from its corner, keeping its left edge anchored', async () => {
      const dateBox = el().querySelector<HTMLElement>('.box[data-key="date"]')!;
      const grip = dateBox.querySelector<HTMLElement>('.grip')!;
      // Drag corner left by 4 mm (17.04 px at 4.26 px/mm) so width shrinks from 44 mm to 40 mm (5 mm per digit).
      grip.dispatchEvent(pointer('pointerdown', 200, 100));
      stage().dispatchEvent(pointer('pointermove', 200 - 17.04, 100));
      stage().dispatchEvent(pointer('pointerup', 200 - 17.04, 100));
      await settle();
      await click('[data-test="save"]');
      const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
      const date = (req.request.body as Layout).front.find((f) => f.key === 'date')!;
      req.flush(layout());
      expect(date).toMatchObject({ xMm: 152, yMm: 8, wMm: 40, hMm: 6 });
    });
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

  it('saves unsaved changes before a test print, so the real print uses what was tested', async () => {
    await click('[data-test="nudge-right"]');
    await click('[data-test="test-print"]');
    expect(printed).toHaveLength(0);
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    expect(req.request.body).toMatchObject({ offsetXMm: 0.5 });
    req.flush({ ...layout(), offsetXMm: 0.5 });
    await settle();
    expect(printed).toHaveLength(1);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  it('does not test print when the save fails', async () => {
    await click('[data-test="nudge-right"]');
    await click('[data-test="test-print"]');
    server.expectOne({ method: 'PUT', url: '/api/layouts/1' })
      .flush({ error: { code: 'invalid', message: 'Not saved' } }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(printed).toHaveLength(0);
    expect(el().textContent).toContain('Not saved');
  });

  it('knows when it holds unsaved changes', async () => {
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await click('[data-test="nudge-right"]');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('draws the sample on screen without the fine adjustment but test-prints with it', async () => {
    await click('[data-test="nudge-right"]');
    await click('[data-test="nudge-right"]');
    const show = el().querySelector<HTMLInputElement>('[data-test="show-sample"]')!;
    show.click();
    await settle();
    const payee = Array.from(el().querySelectorAll<HTMLElement>('cl-cheque-canvas .item')).find((n) => n.textContent?.includes('Sample Party'))!;
    expect(payee.style.getPropertyValue('--x')).toBe('22');
    await click('[data-test="test-print"]');
    server.expectOne({ method: 'PUT', url: '/api/layouts/1' }).flush({ ...layout(), offsetXMm: 1 });
    await settle();
    expect(printed[0][0].items.find((i) => i.key === 'payee')?.xMm).toBe(23);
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

describe('LayoutEditor for a layout without a picture', () => {
  let fixture: ComponentFixture<LayoutEditor>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LayoutEditor);
    fixture.componentRef.setInput('id', '1');
    fixture.detectChanges();
    server.expectOne('/api/layouts/1').flush(layout({ design: 'icici', hasFrontImage: false }));
    server.expectOne('/api/settings').flush(defaultSettings('Acme'));
    await settle();
  });

  it('draws the printed lines of the leaf behind the boxes and says which leaf they show', () => {
    expect(el().querySelector('[data-test="design"]')).not.toBeNull();
    expect(el().querySelector('[data-test="no-picture"]')!.textContent).toContain('typical ICICI Bank leaf');
    expect(el().querySelector<HTMLSelectElement>('[data-test="design-choice"]')!.value).toBe('icici');
  });

  it('shows no design on the back', async () => {
    Array.from(el().querySelectorAll<HTMLButtonElement>('.switch button')).find((b) => b.textContent!.includes('Back'))!.click();
    await settle();
    expect(el().querySelector('[data-test="design"]')).toBeNull();
    expect(el().querySelector('[data-test="no-picture"]')!.textContent).toContain('No picture of the back yet');
  });

  it('changes the design shown and saves it with the layout', async () => {
    const select = el().querySelector<HTMLSelectElement>('[data-test="design-choice"]')!;
    select.value = 'none';
    select.dispatchEvent(new Event('change'));
    await settle();
    expect(el().querySelector('[data-test="design"]')).toBeNull();

    el().querySelector<HTMLElement>('[data-test="save"]')!.click();
    await settle();
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    expect(req.request.body).toMatchObject({ design: 'none' });
    req.flush({ ...layout({ hasFrontImage: false }), ...req.request.body });
    await settle();
  });
});
