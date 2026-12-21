import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { defaultFields, defaultSettings, type Cheque, type Layout } from '@chequeleaf/shared';
import { CropPicture } from '../layouts/crop-picture';
import { AdjustLayout } from './adjust-layout';

const cheque = (over: Partial<Cheque> = {}): Cheque => ({
  id: 5, date: '2026-01-05', partyName: 'Rajesh Collection', amountPaise: 50000, chequeNo: '', crossing: 'ac_payee', purpose: '',
  isRtgs: false, billNo: '', beneficiary: { name: '', accountNo: '', accountType: '', bankName: '', ifsc: '', mobile: '' },
  layoutId: null, status: 'not_printed', printedAt: null, importId: null, ...over,
});
const layout = (over: Partial<Layout> = {}): Layout => ({
  id: 1, name: 'HDFC', isDefault: true, widthMm: 202, heightMm: 92, font: 'Arial', offsetXMm: 0, offsetYMm: 0,
  ...defaultFields(202, 92), design: 'standard', hasFrontImage: true, hasBackImage: false, ...over,
});

describe('AdjustLayout', () => {
  let fixture: ComponentFixture<AdjustLayout>;
  let server: HttpTestingController;
  let saved: Layout[];
  let closed: number;
  let pictures: string[];
  const el = () => fixture.nativeElement as HTMLElement;
  const find = <T extends HTMLElement = HTMLButtonElement>(name: string) => el().querySelector<T>(`[data-test="${name}"]`);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const click = async (name: string) => {
    find(name)!.click();
    await settle();
  };
  const handle = (key: string) => el().querySelector<HTMLElement>(`.handle[data-key="${key}"]`)!;
  const stage = () => el().querySelector<HTMLElement>('.stage')!;
  const item = (text: string) => Array.from(el().querySelectorAll<HTMLElement>('.item')).find((n) => n.textContent?.includes(text))!;
  const pointer = (type: string, x: number, y: number): MouseEvent => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 7 });
    return event;
  };
  /** Drags a handle the way a mouse would: one millimetre is four pixels in these tests. */
  const dragBy = async (key: string, dxPx: number, dyPx: number) => {
    handle(key).dispatchEvent(pointer('pointerdown', 100, 100));
    stage().dispatchEvent(pointer('pointermove', 100 + dxPx, 100 + dyPx));
    stage().dispatchEvent(pointer('pointerup', 100 + dxPx, 100 + dyPx));
    await settle();
  };
  const savedBody = async (): Promise<Layout> => {
    await click('save-positions');
    const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1' });
    const body = req.request.body as Layout;
    req.flush({ ...layout(), ...body, id: 1 });
    await settle();
    return body;
  };
  const field = (body: Layout, key: string) => body.front.find((f) => f.key === key)!;

  async function open(opts: { layout?: Layout; cheque?: Cheque; imageUrl?: string | null } = {}): Promise<void> {
    saved = [];
    closed = 0;
    pictures = [];
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AdjustLayout);
    fixture.componentRef.setInput('layout', opts.layout ?? layout());
    fixture.componentRef.setInput('cheque', opts.cheque ?? cheque());
    fixture.componentRef.setInput('settings', defaultSettings('Acme'));
    fixture.componentRef.setInput('unit', 4);
    fixture.componentRef.setInput('imageUrl', opts.imageUrl === undefined ? '/api/layouts/1/image/front?v=0' : opts.imageUrl);
    fixture.componentInstance.saved.subscribe((l) => saved.push(l));
    fixture.componentInstance.closed.subscribe(() => closed++);
    fixture.componentInstance.pictureChanged.subscribe((side) => pictures.push(side));
    fixture.detectChanges();
    await settle();
  }

  afterEach(() => server.verify());

  it('shows this cheque on the uploaded picture, with a handle on every detail', async () => {
    await open();
    expect(el().querySelector('img')!.getAttribute('src')).toBe('/api/layouts/1/image/front?v=0');
    expect(item('Rajesh Collection')).toBeTruthy();
    expect(Array.from(el().querySelectorAll<HTMLElement>('.handle')).map((h) => h.dataset['key']))
      .toEqual(['payee', 'date', 'words1', 'words2', 'figures', 'crossing']);
    expect(handle('payee').getAttribute('aria-label')).toBe('Move Payee name');
  });

  it('moves a detail by the distance it is dragged, on screen and in what is saved', async () => {
    await open();
    await dragBy('payee', 40, -20);
    expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('32');
    expect(item('Rajesh Collection').style.getPropertyValue('--y')).toBe('15');
    const body = await savedBody();
    expect(field(body, 'payee')).toMatchObject({ xMm: 32, yMm: 15, wMm: 150, hMm: 7 });
    expect(field(body, 'figures')).toMatchObject({ xMm: 158, yMm: 34 });
    expect(body).toMatchObject({ name: 'HDFC', widthMm: 202, heightMm: 92, offsetXMm: 0, offsetYMm: 0 });
  });

  it('hands back the saved layout, keeping its picture', async () => {
    await open();
    await dragBy('payee', 40, 0);
    await savedBody();
    expect(saved).toHaveLength(1);
    expect(saved[0].front.find((f) => f.key === 'payee')!.xMm).toBe(32);
    expect(saved[0].hasFrontImage).toBe(true);
  });

  it('moves the whole date when the date is dragged', async () => {
    await open();
    await dragBy('date', -20, 8);
    const body = await savedBody();
    expect(field(body, 'date')).toMatchObject({ xMm: 147, yMm: 10, wMm: 44, hMm: 6 });
  });

  it('resizes the eight-box date strip from its corner grip so digit spacing updates live', async () => {
    await open();
    expect(el().querySelectorAll('.handle[data-key="date"] .date-cells span')).toHaveLength(8);
    const grip = find<HTMLElement>('resize-date')!;
    // Shrink width by 4 mm (16 px at 4 px/mm): 44 mm -> 40 mm (5 mm per digit box).
    grip.dispatchEvent(pointer('pointerdown', 200, 100));
    stage().dispatchEvent(pointer('pointermove', 184, 100));
    stage().dispatchEvent(pointer('pointerup', 184, 100));
    await settle();
    const body = await savedBody();
    expect(field(body, 'date')).toMatchObject({ xMm: 152, yMm: 8, wMm: 40, hMm: 6 });
  });

  it('moves the detail half a millimetre for each arrow key', async () => {
    await open();
    handle('figures').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    handle('figures').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    handle('figures').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    await settle();
    expect(field(await savedBody(), 'figures')).toMatchObject({ xMm: 157.5, yMm: 35 });
  });

  it('keeps hold of the pointer, and stops moving once it is let go outside the cheque', async () => {
    await open();
    const capture = vi.fn();
    handle('payee').setPointerCapture = capture;
    handle('payee').dispatchEvent(pointer('pointerdown', 100, 100));
    expect(capture).toHaveBeenCalledWith(7);
    handle('payee').dispatchEvent(pointer('lostpointercapture', 100, 100));
    stage().dispatchEvent(pointer('pointermove', 180, 140));
    await settle();
    expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('22');
    expect(find('save-positions')!.disabled).toBe(true);
  });

  it('shifts the whole print on paper without moving the details on the picture', async () => {
    await open({ layout: layout({ offsetXMm: 1 }) });
    await click('shift-right');
    await click('shift-up');
    await click('shift-up');
    expect(el().querySelector('[data-test="shift-now"]')!.textContent).toContain('right 1.5 mm');
    expect(el().querySelector('[data-test="shift-now"]')!.textContent).toContain('down -1 mm');
    expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('22');
    const body = await savedBody();
    expect(body).toMatchObject({ offsetXMm: 1.5, offsetYMm: -1 });
    expect(field(body, 'payee')).toMatchObject({ xMm: 22, yMm: 20 });
  });

  it('has nothing to save until something is moved, and closes without saving', async () => {
    await open();
    expect(find('save-positions')!.disabled).toBe(true);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
    await dragBy('payee', 40, 0);
    expect(find('save-positions')!.disabled).toBe(false);
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
    await click('close-adjust');
    expect(closed).toBe(1);
    expect(saved).toEqual([]);
  });

  it('keeps the moved details when saving fails, and says so', async () => {
    await open();
    await dragBy('payee', 40, 0);
    await click('save-positions');
    server.expectOne({ method: 'PUT', url: '/api/layouts/1' })
      .flush({ error: { code: 'server_error', message: 'Something went wrong.' } }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
    expect(saved).toEqual([]);
    expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('32');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(true);
  });

  it('starts again from the saved positions when another layout is shown', async () => {
    await open();
    await dragBy('payee', 40, 0);
    fixture.componentRef.setInput('layout', layout({ id: 2, name: 'SBI' }));
    await settle();
    expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('22');
    expect(fixture.componentInstance.hasUnsavedChanges()).toBe(false);
  });

  describe('the picture of the cheque', () => {
    const choose = async (file: File) => {
      const picker = find<HTMLInputElement>('picture-file')!;
      Object.defineProperty(picker, 'files', { configurable: true, value: [file] });
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
    };
    let made: string[];
    beforeEach(() => {
      made = [];
      URL.createObjectURL = () => { made.push('blob:picture'); return 'blob:picture'; };
      URL.revokeObjectURL = () => undefined;
    });

    it('asks for a picture when the layout has none', async () => {
      await open({ imageUrl: null });
      expect(el().querySelector('img')).toBeNull();
      expect(el().textContent).toContain('Upload picture of your cheque');
      expect(el().textContent).toContain('No picture of your cheque yet');
    });

    it('uploads the cropped picture to the layout and tells the screen', async () => {
      await open({ imageUrl: null });
      await choose(new File(['x'], 'leaf.png', { type: 'image/png' }));
      const crop = fixture.debugElement.query(By.directive(CropPicture));
      expect(crop).not.toBeNull();
      expect(el().querySelector('.stage .handle')).toBeNull();

      crop.componentInstance.cropped.emit(new Blob(['cut'], { type: 'image/png' }));
      await settle();
      const req = server.expectOne({ method: 'PUT', url: '/api/layouts/1/image/front' });
      expect(req.request.body instanceof FormData).toBe(true);
      req.flush(null);
      await settle();

      expect(pictures).toEqual(['front']);
      expect(fixture.debugElement.query(By.directive(CropPicture))).toBeNull();
      expect(handle('payee')).toBeTruthy();
    });

    it('keeps moved details through a picture upload', async () => {
      await open({ imageUrl: null });
      await dragBy('payee', 40, 0);
      await choose(new File(['x'], 'leaf.jpg', { type: 'image/jpeg' }));
      fixture.debugElement.query(By.directive(CropPicture)).componentInstance.cropped.emit(new Blob(['cut'], { type: 'image/jpeg' }));
      await settle();
      server.expectOne({ method: 'PUT', url: '/api/layouts/1/image/front' }).flush(null);
      await settle();
      expect(item('Rajesh Collection').style.getPropertyValue('--x')).toBe('32');
    });

    it('refuses a file that is not a JPEG or PNG picture', async () => {
      await open({ imageUrl: null });
      await choose(new File(['x'], 'leaf.pdf', { type: 'application/pdf' }));
      expect(el().querySelector('[role="alert"]')!.textContent).toContain('Choose a JPEG or PNG picture.');
      expect(fixture.debugElement.query(By.directive(CropPicture))).toBeNull();
      expect(made).toEqual([]);
    });
  });
});
