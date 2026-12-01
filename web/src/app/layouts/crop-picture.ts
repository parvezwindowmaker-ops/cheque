import { ChangeDetectionStrategy, Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { CropRect, cropToBlob } from './crop';

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** Shows a chosen picture and lets the user drag a rectangle around the cheque. Emits the cut-out picture. */
@Component({
  selector: 'cl-crop-picture',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="muted">Drag the corners so the rectangle sits exactly on the edges of the cheque.</p>
    <div class="stage" (pointermove)="drag($event)" (pointerup)="end()" (pointercancel)="end()" (lostpointercapture)="end()">
      <img #picture [src]="url()" alt="The picture you chose" draggable="false" (load)="loaded()" />
      @if (rect(); as r) {
        <div class="frame" [style.left.px]="r.x" [style.top.px]="r.y" [style.width.px]="r.w" [style.height.px]="r.h"
          (pointerdown)="start($event, 'move')">
          @for (h of handles; track h) {
            <span [class]="'handle ' + h" (pointerdown)="start($event, h)"></span>
          }
        </div>
      }
    </div>
    @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
    <div class="row">
      <button class="btn btn-primary" type="button" [disabled]="!rect() || busy()" (click)="confirm()">Use this area</button>
      <button class="btn" type="button" (click)="cancelled.emit()">Cancel</button>
    </div>
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; }
    .stage { position: relative; display: inline-block; align-self: flex-start; line-height: 0; touch-action: none; user-select: none; overflow: hidden; }
    /* The limit is a fixed length, not a percentage, so the stage is exactly as wide as the picture and the dimmed surround stops at its edge. */
    img { max-width: min(860px, calc(100vw - 330px)); max-height: 70vh; display: block; }
    .frame { position: absolute; border: 2px solid var(--accent); box-shadow: 0 0 0 9999px rgba(27, 35, 48, 0.45); cursor: move; }
    .handle { position: absolute; width: 14px; height: 14px; background: var(--surface); border: 2px solid var(--accent); border-radius: 50%; }
    .nw { left: -8px; top: -8px; cursor: nwse-resize; }
    .ne { right: -8px; top: -8px; cursor: nesw-resize; }
    .sw { left: -8px; bottom: -8px; cursor: nesw-resize; }
    .se { right: -8px; bottom: -8px; cursor: nwse-resize; }
  `,
})
export class CropPicture {
  /** An object URL for the file the user chose. */
  readonly url = input.required<string>();
  readonly mime = input<'image/jpeg' | 'image/png'>('image/jpeg');
  readonly cropped = output<Blob>();
  readonly cancelled = output<void>();

  private readonly picture = viewChild.required<ElementRef<HTMLImageElement>>('picture');
  protected readonly handles: Handle[] = ['nw', 'ne', 'sw', 'se'];
  /** The rectangle in screen pixels, relative to the shown picture. */
  protected readonly rect = signal<CropRect | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly shown = signal({ w: 0, h: 0 });
  private active: { handle: Handle; startX: number; startY: number; from: CropRect } | null = null;

  protected loaded(): void {
    const img = this.picture().nativeElement;
    this.shown.set({ w: img.clientWidth, h: img.clientHeight });
    const inset = Math.round(Math.min(img.clientWidth, img.clientHeight) * 0.04);
    this.rect.set({ x: inset, y: inset, w: img.clientWidth - 2 * inset, h: img.clientHeight - 2 * inset });
  }

  protected start(event: PointerEvent, handle: Handle): void {
    const from = this.rect();
    if (!from) return;
    event.stopPropagation();
    event.preventDefault();
    // The corner keeps receiving the pointer until the button is released, even outside the picture.
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.active = { handle, startX: event.clientX, startY: event.clientY, from };
  }

  protected drag(event: PointerEvent): void {
    const a = this.active;
    if (!a) return;
    const dx = event.clientX - a.startX;
    const dy = event.clientY - a.startY;
    const { w: maxW, h: maxH } = this.shown();
    const min = 30;
    let { x, y, w, h } = a.from;
    if (a.handle === 'move') {
      x = Math.min(Math.max(x + dx, 0), maxW - w);
      y = Math.min(Math.max(y + dy, 0), maxH - h);
    } else {
      let left = x, top = y, right = x + w, bottom = y + h;
      if (a.handle.includes('w')) left = Math.min(Math.max(left + dx, 0), right - min);
      if (a.handle.includes('e')) right = Math.max(Math.min(right + dx, maxW), left + min);
      if (a.handle.includes('n')) top = Math.min(Math.max(top + dy, 0), bottom - min);
      if (a.handle.includes('s')) bottom = Math.max(Math.min(bottom + dy, maxH), top + min);
      x = left; y = top; w = right - left; h = bottom - top;
    }
    this.rect.set({ x, y, w, h });
  }

  protected end(): void {
    this.active = null;
  }

  protected async confirm(): Promise<void> {
    const r = this.rect();
    if (!r) return;
    const img = this.picture().nativeElement;
    // The picture is shown smaller than it is; convert the rectangle back to the picture's own pixels.
    const k = img.naturalWidth / img.clientWidth;
    this.busy.set(true);
    this.error.set('');
    try {
      this.cropped.emit(await cropToBlob(img, { x: r.x * k, y: r.y * k, w: r.w * k, h: r.h * k }, this.mime()));
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'The picture could not be prepared.');
    } finally {
      this.busy.set(false);
    }
  }
}
