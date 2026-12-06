import { ComponentFixture, TestBed } from '@angular/core/testing';
import { chequeDesign, type PrintItem } from '@chequeleaf/shared';
import { ChequeCanvas } from './cheque-canvas';

const item = (over: Partial<PrintItem> = {}): PrintItem => ({
  key: 'payee', kind: 'text', text: '**HP Power Pvt Ltd.**', xMm: 22, yMm: 20, wMm: 150, hMm: 7,
  fontPt: 12, bold: true, align: 'left', rotationDeg: 0, ...over,
});

describe('ChequeCanvas', () => {
  let fixture: ComponentFixture<ChequeCanvas>;
  const el = () => fixture.nativeElement as HTMLElement;
  const render = async (inputs: Record<string, unknown>) => {
    fixture = TestBed.createComponent(ChequeCanvas);
    fixture.componentRef.setInput('widthMm', 202);
    fixture.componentRef.setInput('heightMm', 92);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
  };

  it('positions every item in millimetres from the corner of the leaf', async () => {
    await render({ items: [item()] });
    const node = el().querySelector<HTMLElement>('.item')!;
    expect(node.style.getPropertyValue('--x')).toBe('22');
    expect(node.style.getPropertyValue('--y')).toBe('20');
    expect(node.style.getPropertyValue('--iw')).toBe('150');
    expect(node.textContent?.trim()).toBe('**HP Power Pvt Ltd.**');
    expect(el().querySelector<HTMLElement>('.leaf')!.style.getPropertyValue('--u')).toBe('1mm');
  });

  it('uses the given unit on screen', async () => {
    await render({ items: [item()], unit: '4px' });
    expect(el().querySelector<HTMLElement>('.leaf')!.style.getPropertyValue('--u')).toBe('4px');
  });

  it('draws no picture unless one is given', async () => {
    await render({ items: [item()] });
    expect(el().querySelector('img')).toBeNull();
    await render({ items: [item()], imageUrl: '/api/layouts/1/image/front' });
    expect(el().querySelector('img')?.getAttribute('src')).toBe('/api/layouts/1/image/front');
  });

  it('draws the printed design of the leaf behind the details when there is no picture', async () => {
    await render({ items: [item()], design: chequeDesign('sbi') });
    const svg = el().querySelector('[data-test="design"]')!;
    expect(svg.getAttribute('viewBox')).toBe('0 0 202 92');
    const words = Array.from(svg.querySelectorAll('text')).map((t) => t.textContent);
    expect(words).toEqual(expect.arrayContaining(['Pay', 'Rupees', '₹', 'A/c No.', 'Please sign above']));
    expect(svg.querySelectorAll('line').length).toBeGreaterThan(3);
    // The details still sit on top of it.
    expect(el().querySelector('.item')!.textContent?.trim()).toBe('**HP Power Pvt Ltd.**');
  });

  it('shows the picture instead of the design once there is one, and no design for a plain leaf', async () => {
    await render({ design: chequeDesign('sbi'), imageUrl: '/api/layouts/1/image/front' });
    expect(el().querySelector('[data-test="design"]')).toBeNull();
    expect(el().querySelector('img')).not.toBeNull();
    await render({ design: chequeDesign('none') });
    expect(el().querySelector('[data-test="design"]')).toBeNull();
  });

  it('outlines every item for the test print', async () => {
    await render({ items: [item(), item({ key: 'figures' })], outlines: true });
    const nodes = Array.from(el().querySelectorAll('.item'));
    expect(nodes).toHaveLength(2);
    expect(nodes.every((n) => n.classList.contains('outlined'))).toBe(true);
  });

  it('marks the crossing so it is drawn between two lines', async () => {
    await render({ items: [item({ key: 'crossing', kind: 'crossing', text: 'A/c Payee', rotationDeg: -30 })] });
    const node = el().querySelector<HTMLElement>('.item')!;
    expect(node.classList.contains('crossing')).toBe(true);
    expect(node.style.getPropertyValue('--rot')).toBe('-30deg');
  });
});
