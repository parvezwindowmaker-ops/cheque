import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CropPicture } from './crop-picture';

describe('CropPicture', () => {
  let fixture: ComponentFixture<CropPicture>;
  const el = () => fixture.nativeElement as HTMLElement;
  const pointer = (type: string, x: number, y: number): MouseEvent => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 3 });
    return event;
  };
  const frameLeft = () => parseFloat(el().querySelector<HTMLElement>('.frame')!.style.left);

  beforeEach(async () => {
    fixture = TestBed.createComponent(CropPicture);
    fixture.componentRef.setInput('url', 'blob:picture');
    fixture.detectChanges();
    const img = el().querySelector('img')!;
    // The test screen draws nothing, so the picture is given the size it would be shown at.
    Object.defineProperty(img, 'clientWidth', { value: 800 });
    Object.defineProperty(img, 'clientHeight', { value: 400 });
    img.dispatchEvent(new Event('load'));
    await fixture.whenStable();
  });

  it('starts with a rectangle just inside the picture', () => {
    const frame = el().querySelector<HTMLElement>('.frame')!;
    expect(frame.style.left).toBe('16px');
    expect(frame.style.width).toBe('768px');
  });

  it('moves a corner with the mouse', async () => {
    el().querySelector<HTMLElement>('.handle.nw')!.dispatchEvent(pointer('pointerdown', 16, 16));
    el().querySelector<HTMLElement>('.stage')!.dispatchEvent(pointer('pointermove', 46, 36));
    await fixture.whenStable();
    expect(frameLeft()).toBe(46);
  });

  it('keeps hold of the pointer, so the drag still ends when the button is released outside the picture', () => {
    const capture = vi.fn();
    const handle = el().querySelector<HTMLElement>('.handle.se')!;
    handle.setPointerCapture = capture;
    handle.dispatchEvent(pointer('pointerdown', 780, 380));
    expect(capture).toHaveBeenCalledWith(3);
  });

  it('stops moving the corner once the pointer is lost', async () => {
    const handle = el().querySelector<HTMLElement>('.handle.nw')!;
    handle.dispatchEvent(pointer('pointerdown', 16, 16));
    handle.dispatchEvent(pointer('lostpointercapture', 16, 16));
    el().querySelector<HTMLElement>('.stage')!.dispatchEvent(pointer('pointermove', 46, 36));
    await fixture.whenStable();
    expect(frameLeft()).toBe(16);
  });
});
