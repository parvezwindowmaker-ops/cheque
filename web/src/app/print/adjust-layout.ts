import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal, untracked } from '@angular/core';
import { buildPrintItems, chequeDesign, type Cheque, type FieldBox, type Layout, type Settings } from '@chequeleaf/shared';
import { errorMessage } from '../core/errors';
import { CropPicture } from '../layouts/crop-picture';
import { snapMm } from '../layouts/geometry';
import { LayoutsApi, type Side } from '../layouts/layouts-api';
import { ChequeCanvas } from './cheque-canvas';
import { handlesFor, moveFields, resizeField, type MoveHandle } from './move-fields';
import { TextMeasure } from './text-measure';

const STEP_MM = 0.5;
const MAX_SHIFT_MM = 20;
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

/** The parts of a layout that can be changed here, and whether they differ from what is saved. */
interface Draft {
  front: FieldBox[];
  back: FieldBox[];
  offsetXMm: number;
  offsetYMm: number;
  dirty: boolean;
}

/**
 * Shows one cheque on the picture of its leaf and lets the user drag each detail to where it belongs,
 * add or replace the picture, and shift the whole print for a printer that lands a little off.
 * The new positions are saved to the layout, so every cheque printed with it follows.
 */
@Component({
  selector: 'cl-adjust-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChequeCanvas, CropPicture],
  template: `
    @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
    @if (cropUrl(); as url) {
      <div class="card">
        <h2>Crop the picture of {{ sideName() }}</h2>
        <cl-crop-picture [url]="url" [mime]="cropMime()" (cropped)="upload($event)" (cancelled)="closeCrop()" />
      </div>
    } @else {
      <div class="notice bar">
        <span>Drag a detail to where it belongs on the cheque (drag the date's corner to match its 8 boxes). Arrow keys move it 0.5 mm.</span>
        <span class="grow"></span>
        <span class="acts">
          <label class="btn btn-small">
            {{ imageUrl() ? 'Replace picture' : 'Upload picture of ' + sideName() }}
            <input type="file" data-test="picture-file" accept="image/png,image/jpeg" hidden (change)="chooseFile($event)" />
          </label>
          <button class="btn btn-small btn-primary" type="button" data-test="save-positions" [disabled]="!draft().dirty || saving()" (click)="save()">
            Save positions
          </button>
          <button class="btn btn-small" type="button" data-test="close-adjust" (click)="closed.emit()">{{ draft().dirty ? 'Cancel' : 'Done' }}</button>
        </span>
      </div>

      <div class="stage" (pointermove)="drag($event)" (pointerup)="endDrag()" (pointercancel)="endDrag()" (lostpointercapture)="endDrag()">
        <cl-cheque-canvas
          [widthMm]="layout().widthMm" [heightMm]="layout().heightMm" [font]="layout().font" [unit]="unit() + 'px'"
          [imageUrl]="imageUrl()" [design]="design()" [items]="items()"
        >
          @for (h of handles(); track h.key) {
            <button
              type="button" class="handle" [attr.data-key]="h.key" [class.selected]="h.key === selectedKey()"
              [style.left.px]="h.xMm * unit()" [style.top.px]="h.yMm * unit()"
              [style.width.px]="h.wMm * unit()" [style.height.px]="h.hMm * unit()"
              [style.transform]="'rotate(' + h.rotationDeg + 'deg)'"
              [attr.aria-label]="'Move ' + h.label"
              (pointerdown)="startDrag($event, h, 'move')" (focus)="selectedKey.set(h.key)" (keydown)="nudge($event, h)"
            >
              @if (h.key === 'date') {
                <span class="date-cells" aria-hidden="true">
                  @for (_ of dateCells; track $index) { <span></span> }
                </span>
                <span class="grip" data-test="resize-date" (pointerdown)="startDrag($event, h, 'resize')"></span>
              }
              <span class="tag">{{ h.label }}</span>
            </button>
          }
        </cl-cheque-canvas>
      </div>
      @if (!imageUrl()) {
        <p class="muted">No picture of {{ sideName() }} yet. Upload a scan or photo of a blank leaf to see exactly where each detail will land.</p>
      }

      <div class="row shift">
        <span>Whole print a little off on paper? Shift it:</span>
        <button class="btn btn-small" type="button" data-test="shift-left" (click)="shift(-1, 0)" aria-label="Shift the print left">←</button>
        <button class="btn btn-small" type="button" data-test="shift-right" (click)="shift(1, 0)" aria-label="Shift the print right">→</button>
        <button class="btn btn-small" type="button" data-test="shift-up" (click)="shift(0, -1)" aria-label="Shift the print up">↑</button>
        <button class="btn btn-small" type="button" data-test="shift-down" (click)="shift(0, 1)" aria-label="Shift the print down">↓</button>
        <span class="mono muted" data-test="shift-now">right {{ draft().offsetXMm }} mm · down {{ draft().offsetYMm }} mm</span>
        <span class="muted">This corrects the printer, so the picture here does not move.</span>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
    .bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; align-self: stretch; border-color: var(--accent); background: var(--accent-soft); }
    .acts { display: inline-flex; gap: 8px; flex: none; }
    .card { align-self: stretch; }
    .stage { position: relative; background: #fff; border: 1px solid var(--line); touch-action: none; user-select: none; max-width: 100%; overflow: auto; }
    .handle {
      position: absolute; padding: 0; margin: 0; font: inherit; cursor: move;
      background: transparent; border: 1px dashed var(--accent); border-radius: 2px;
    }
    /* Outlines only, so the printed words of the cheque picture stay readable through the handles. */
    .handle:hover, .handle.selected { background: rgba(15, 92, 77, 0.06); border-style: solid; }
    .handle.selected { outline: 2px solid var(--accent); z-index: 2; }
    .tag {
      position: absolute; left: 0; top: -15px; font-size: 10px; line-height: 14px; padding: 0 4px; white-space: nowrap;
      background: var(--accent); color: var(--accent-ink); border-radius: 2px 2px 0 0; pointer-events: none; opacity: 0;
    }
    .handle:hover .tag, .handle.selected .tag, .handle:focus-visible .tag { opacity: 1; }
    .date-cells { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(8, 1fr); pointer-events: none; }
    .date-cells span + span { border-left: 1px dashed var(--accent); opacity: 0.65; }
    .grip { position: absolute; right: -5px; bottom: -5px; width: 10px; height: 10px; background: var(--surface); border: 1px solid var(--accent); cursor: nwse-resize; }
    .shift { align-self: stretch; }
    p { margin: 0; }
  `,
})
export class AdjustLayout {
  readonly layout = input.required<Layout>();
  readonly cheque = input.required<Cheque>();
  readonly settings = input.required<Settings>();
  /** Screen pixels per millimetre. */
  readonly unit = input.required<number>();
  readonly side = input<Side>('front');
  readonly imageUrl = input<string | null>(null);

  /** The layout as saved, with the new positions. */
  readonly saved = output<Layout>();
  /** A picture was uploaded for this side of the layout. */
  readonly pictureChanged = output<Side>();
  readonly closed = output<void>();

  private readonly api = inject(LayoutsApi);
  private readonly measure = inject(TextMeasure);

  /** Starts from the saved layout, and starts again only when a different layout is shown. */
  protected readonly draft = linkedSignal<number, Draft>({
    source: () => this.layout().id,
    computation: () => {
      const l = untracked(this.layout);
      return { front: l.front, back: l.back, offsetXMm: l.offsetXMm, offsetYMm: l.offsetYMm, dirty: false };
    },
  });
  protected readonly selectedKey = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly cropUrl = signal<string | null>(null);
  protected readonly cropMime = signal<'image/jpeg' | 'image/png'>('image/jpeg');
  /** The layout and side the picture being cropped was chosen for. */
  protected readonly dateCells = [0, 1, 2, 3, 4, 5, 6, 7];
  private cropFor: { id: number; side: Side } = { id: 0, side: 'front' };
  private active: { key: string; keys: string[]; mode: 'move' | 'resize'; startX: number; startY: number; from: FieldBox[] } | null = null;

  protected readonly sideName = computed(() => (this.side() === 'front' ? 'your cheque' : 'the back'));
  /** The leaf's printed lines, shown behind the front until a picture is added. */
  protected readonly design = computed(() => (this.side() === 'front' ? chequeDesign(this.layout().design) : null));
  /** The layout with the positions as they are on screen now. */
  private readonly working = computed<Layout>(() => {
    const { front, back, offsetXMm, offsetYMm } = this.draft();
    return { ...this.layout(), front, back, offsetXMm, offsetYMm };
  });
  protected readonly items = computed(() => buildPrintItems({
    cheque: this.cheque(), layout: this.working(), settings: this.settings(), side: this.side(),
    measureMm: this.measure.measureFor(this.layout().font), forScreen: true,
  }).items);
  protected readonly handles = computed(() => handlesFor(this.draft()[this.side()], this.side()));

  /** True while details have been moved and not saved. Asked before the user leaves. */
  hasUnsavedChanges(): boolean {
    return this.draft().dirty;
  }

  private move(keys: string[], from: FieldBox[], dxMm: number, dyMm: number): void {
    const l = this.layout();
    this.draft.update((d) => ({ ...d, [this.side()]: moveFields(from, keys, dxMm, dyMm, l.widthMm, l.heightMm), dirty: true }));
  }

  private resize(key: string, from: FieldBox[], dwMm: number, dhMm: number): void {
    const l = this.layout();
    this.draft.update((d) => ({ ...d, [this.side()]: resizeField(from, key, dwMm, dhMm, l.widthMm, l.heightMm), dirty: true }));
  }

  protected startDrag(event: PointerEvent, handle: MoveHandle, mode: 'move' | 'resize' = 'move'): void {
    event.stopPropagation();
    // The handle keeps receiving the pointer until the button is released, so the drag also ends when that happens outside the cheque.
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.selectedKey.set(handle.key);
    this.active = { key: handle.key, keys: handle.keys, mode, startX: event.clientX, startY: event.clientY, from: this.draft()[this.side()] };
  }

  protected drag(event: PointerEvent): void {
    const a = this.active;
    if (!a) return;
    const dx = snapMm(event.clientX - a.startX, this.unit());
    const dy = snapMm(event.clientY - a.startY, this.unit());
    // Nothing is touched until the pointer has travelled at least half a millimetre, so a plain click changes nothing.
    if (dx === 0 && dy === 0 && this.draft()[this.side()] === a.from) return;
    if (a.mode === 'resize') {
      this.resize(a.key, a.from, dx, dy);
      return;
    }
    this.move(a.keys, a.from, dx, dy);
  }

  protected endDrag(): void {
    this.active = null;
  }

  protected nudge(event: KeyboardEvent, handle: MoveHandle): void {
    const by = ARROWS[event.key];
    if (!by) return;
    event.preventDefault();
    this.selectedKey.set(handle.key);
    if (event.shiftKey && handle.key === 'date') {
      this.resize(handle.key, this.draft()[this.side()], by[0] * STEP_MM, by[1] * STEP_MM);
      return;
    }
    this.move(handle.keys, this.draft()[this.side()], by[0] * STEP_MM, by[1] * STEP_MM);
  }

  protected shift(dx: number, dy: number): void {
    const limit = (n: number) => Math.min(Math.max(n, -MAX_SHIFT_MM), MAX_SHIFT_MM);
    this.draft.update((d) => ({
      ...d, offsetXMm: limit(d.offsetXMm + dx * STEP_MM), offsetYMm: limit(d.offsetYMm + dy * STEP_MM), dirty: true,
    }));
  }

  protected async save(): Promise<void> {
    if (this.saving() || !this.draft().dirty) return;
    const sent = this.working();
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await this.api.save(sent);
      this.draft.update((d) => ({ ...d, dirty: false }));
      // Whether there is a picture is not part of what was saved, and one may have been uploaded meanwhile.
      const now = this.layout();
      this.saved.emit({ ...saved, hasFrontImage: now.hasFrontImage, hasBackImage: now.hasBackImage });
    } catch (err) {
      this.error.set(errorMessage(err, 'The new positions could not be saved.'));
    } finally {
      this.saving.set(false);
    }
  }

  protected chooseFile(event: Event): void {
    const picker = event.target as HTMLInputElement;
    const file = picker.files?.[0];
    picker.value = '';
    if (!file) return;
    if (file.type !== 'image/png' && file.type !== 'image/jpeg') {
      this.error.set('Choose a JPEG or PNG picture.');
      return;
    }
    this.error.set('');
    this.cropFor = { id: this.layout().id, side: this.side() };
    this.cropMime.set(file.type === 'image/png' ? 'image/png' : 'image/jpeg');
    this.cropUrl.set(URL.createObjectURL(file));
  }

  protected closeCrop(): void {
    const url = this.cropUrl();
    if (url) URL.revokeObjectURL(url);
    this.cropUrl.set(null);
  }

  protected async upload(picture: Blob): Promise<void> {
    if (picture.size > MAX_PICTURE_BYTES) {
      this.error.set('That picture is larger than 10 MB. Crop closer to the cheque or use a smaller scan.');
      return;
    }
    try {
      await this.api.uploadImage(this.cropFor.id, this.cropFor.side, picture);
      this.closeCrop();
      this.pictureChanged.emit(this.cropFor.side);
    } catch (err) {
      this.error.set(errorMessage(err, 'The picture could not be uploaded.'));
    }
  }
}
