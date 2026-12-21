import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  FONTS, NO_DESIGN, READY_LAYOUTS, buildPrintItems, chequeDesign, defaultSettings, sampleCheque,
  type FieldBox, type Layout, type PrintItem, type Settings,
} from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { ChequeCanvas } from '../print/cheque-canvas';
import { PrintService } from '../print/print-service';
import { TextMeasure } from '../print/text-measure';
import { CropPicture } from './crop-picture';
import { FIELD_LABELS } from './field-labels';
import { clampBox, snapMm } from './geometry';
import { LayoutsApi, type Side } from './layouts-api';

const STEP_MM = 0.5;
const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

@Component({
  selector: 'cl-layout-editor',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ChequeCanvas, CropPicture],
  template: `
    @if (layout(); as l) {
      <div class="page-head">
        <a class="btn btn-quiet" routerLink="/layouts">‹ Layouts</a>
        <h1>{{ l.name }}</h1>
        @if (dirty()) { <span class="badge badge-warn">Unsaved changes</span> }
        @if (savedNote()) { <span class="badge badge-ok">Saved</span> }
        <button class="btn btn-primary" type="button" data-test="save" [disabled]="saving()" (click)="save()">Save</button>
      </div>
      @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }

      @if (cropUrl(); as url) {
        <div class="card">
          <h2>Crop the {{ cropSide() }} picture</h2>
          <cl-crop-picture [url]="url" [mime]="cropMime()" (cropped)="upload($event)" (cancelled)="closeCrop()" />
        </div>
      } @else {
        <div class="card row tools">
          <label class="field" style="flex: 2 1 200px"><span>Layout name</span>
            <input type="text" maxlength="60" [value]="l.name" #nameBox (change)="patch({ name: nameBox.value.trim() || l.name })" />
          </label>
          <label class="field" style="width: 96px"><span>Width, mm</span>
            <input type="number" min="50" max="400" step="0.5" [value]="l.widthMm" #w (change)="resize(w.valueAsNumber, l.heightMm)" />
          </label>
          <label class="field" style="width: 96px"><span>Height, mm</span>
            <input type="number" min="30" max="300" step="0.5" [value]="l.heightMm" #h (change)="resize(l.widthMm, h.valueAsNumber)" />
          </label>
          <label class="field" style="width: 170px"><span>Font</span>
            <select #fontBox (change)="patch({ font: fontBox.value })">
              @for (f of fonts; track f) { <option [value]="f" [selected]="f === l.font">{{ f }}</option> }
            </select>
          </label>
          <label class="field" style="width: 230px"><span>Cheque design shown behind</span>
            <select data-test="design-choice" #designBox (change)="patch({ design: designBox.value })">
              @for (d of designs; track d.key) { <option [value]="d.key" [selected]="d.key === l.design">{{ d.name }}</option> }
            </select>
          </label>
        </div>

        <div class="row" style="margin: 14px 0 10px">
          <div class="switch" role="group" aria-label="Side of the cheque">
            <button type="button" [class.on]="side() === 'front'" (click)="showSide('front')">Front</button>
            <button type="button" [class.on]="side() === 'back'" (click)="showSide('back')">Back (RTGS/NEFT)</button>
          </div>
          <label class="btn btn-small">
            {{ hasPicture() ? 'Replace picture' : 'Upload picture of the ' + side() }}
            <input type="file" accept="image/png,image/jpeg" hidden (change)="chooseFile($event)" />
          </label>
          <label class="check"><input type="checkbox" data-test="show-sample" [checked]="showSample()" #s (change)="showSample.set(s.checked)" /> Show sample text</label>
          <label class="check"><input type="checkbox" data-test="show-names" [checked]="showNames()" #nm (change)="showNames.set(nm.checked)" /> Show box names</label>
          <span class="grow"></span>
          <span class="muted">Drag a box to move it, drag its corner to resize. Arrow keys move it 0.5 mm. Point at a box to see its name.</span>
        </div>

        <div class="work">
          <div class="stage" [class.names]="showNames()" (pointermove)="drag($event)" (pointerup)="endDrag()" (pointercancel)="endDrag()" (lostpointercapture)="endDrag()">
            <cl-cheque-canvas
              [widthMm]="l.widthMm" [heightMm]="l.heightMm" [font]="l.font" [unit]="pxPerMm() + 'px'"
              [imageUrl]="imageUrl()" [design]="design()" [items]="sampleItems()"
            >
              @for (f of fields(); track f.key) {
                <button
                  type="button" class="box" [attr.data-key]="f.key"
                  [class.selected]="f.key === selectedKey()" [class.off]="!f.enabled"
                  [style.left.px]="f.xMm * pxPerMm()" [style.top.px]="f.yMm * pxPerMm()"
                  [style.width.px]="f.wMm * pxPerMm()" [style.height.px]="f.hMm * pxPerMm()"
                  [style.transform]="'rotate(' + f.rotationDeg + 'deg)'"
                  [attr.aria-label]="label(f.key)" [attr.aria-pressed]="f.key === selectedKey()"
                  (click)="selectedKey.set(f.key)" (pointerdown)="startDrag($event, f, 'move')" (keydown)="nudgeField($event, f)"
                >
                  @if (f.key === 'date') {
                    <span class="date-cells" aria-hidden="true">
                      @for (_ of dateCells; track $index) { <span></span> }
                    </span>
                  }
                  <span class="tag">{{ label(f.key) }}</span>
                  <span class="grip" (pointerdown)="startDrag($event, f, 'resize')"></span>
                </button>
              }
            </cl-cheque-canvas>
            @if (!hasPicture()) {
              <div class="no-picture muted" data-test="no-picture">
                @if (design(); as d) {
                  The lines show a typical {{ d.name }} leaf. Upload a picture of your own cheque to place the boxes exactly.
                } @else {
                  No picture of the {{ side() }} yet. The boxes can still be placed by measurement.
                }
              </div>
            }
          </div>

          <aside class="card panel">
            @if (selected(); as f) {
              <h2>{{ label(f.key) }}</h2>
              @if (f.key === 'date') {
                <p class="muted">Eight equal boxes (DDMMYYYY). Drag the corner or change Width to match your cheque's 8 date boxes.</p>
              }
              <label class="check">
                <input type="checkbox" data-test="field-enabled" [checked]="f.enabled" #en (change)="setEnabled(f, en.checked)" /> Print this field
              </label>
              <label class="field"><span>Font size, pt</span>
                <input type="number" min="6" max="36" step="0.5" [value]="f.fontPt" #pt (change)="patchField(f.key, { fontPt: limit(pt.valueAsNumber, 6, 36, f.fontPt) })" />
              </label>
              <label class="check"><input type="checkbox" [checked]="f.bold" #b (change)="patchField(f.key, { bold: b.checked })" /> Bold</label>
              @if (f.key !== 'date') {
                <label class="field"><span>Alignment</span>
                  <select #al (change)="setAlign(f.key, al.value)">
                    <option value="left" [selected]="f.align === 'left'">Left</option>
                    <option value="center" [selected]="f.align === 'center'">Centre</option>
                    <option value="right" [selected]="f.align === 'right'">Right</option>
                  </select>
                </label>
              }
              @if (f.key === 'crossing') {
                <label class="field"><span>Angle, degrees</span>
                  <input type="number" min="-90" max="90" step="1" [value]="f.rotationDeg" #an (change)="patchField(f.key, { rotationDeg: limit(an.valueAsNumber, -90, 90, f.rotationDeg) })" />
                </label>
              }
              <div class="dims">
                <label class="field"><span>Left, mm</span>
                  <input type="number" min="0" [max]="l.widthMm" step="0.5" data-test="field-x" [value]="f.xMm" #fx (change)="setBox(f, { xMm: fx.valueAsNumber })" />
                </label>
                <label class="field"><span>Top, mm</span>
                  <input type="number" min="0" [max]="l.heightMm" step="0.5" data-test="field-y" [value]="f.yMm" #fy (change)="setBox(f, { yMm: fy.valueAsNumber })" />
                </label>
                <label class="field"><span>Width, mm</span>
                  <input type="number" [min]="minWidth(f.key)" [max]="l.widthMm" step="0.5" data-test="field-w" [value]="f.wMm" #fw (change)="setBox(f, { wMm: fw.valueAsNumber })" />
                </label>
                <label class="field"><span>Height, mm</span>
                  <input type="number" min="2" [max]="l.heightMm" step="0.5" data-test="field-h" [value]="f.hMm" #fh (change)="setBox(f, { hMm: fh.valueAsNumber })" />
                </label>
              </div>
              @if (f.key === 'date') {
                <p class="muted mono">{{ cellWidth(f) }} mm per digit box</p>
              }
            } @else {
              <h2>Fields</h2>
              <p class="muted">Select a box on the cheque to change its size, style or switch it off.</p>
            }
          </aside>
        </div>

        <div class="card row" style="margin-top: 14px">
          <div>
            <h2>Fine adjustment</h2>
            <div class="row">
              <button class="btn btn-small" type="button" data-test="nudge-left" (click)="nudgeAll(-1, 0)" aria-label="Move everything left">←</button>
              <button class="btn btn-small" type="button" data-test="nudge-right" (click)="nudgeAll(1, 0)" aria-label="Move everything right">→</button>
              <button class="btn btn-small" type="button" data-test="nudge-up" (click)="nudgeAll(0, -1)" aria-label="Move everything up">↑</button>
              <button class="btn btn-small" type="button" data-test="nudge-down" (click)="nudgeAll(0, 1)" aria-label="Move everything down">↓</button>
              <span class="mono muted">right {{ l.offsetXMm }} mm · down {{ l.offsetYMm }} mm</span>
            </div>
          </div>
          <span class="grow"></span>
          <div class="test-print">
            <button class="btn" type="button" data-test="test-print" (click)="testPrint()">Test print on plain paper</button>
            <span class="muted">Print at 100% (Actual size) with margins set to None, then hold the page against a real cheque.</span>
          </div>
        </div>
      }
    } @else if (error()) {
      <div class="notice notice-error" role="alert">{{ error() }}</div>
    } @else {
      <p class="muted">Loading…</p>
    }
  `,
  styles: `
    .tools { align-items: flex-end; }
    .switch { display: inline-flex; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
    .switch button { font: inherit; font-weight: 500; border: 0; background: var(--surface); padding: 6px 12px; cursor: pointer; color: var(--ink); }
    .switch button.on { background: var(--accent); color: var(--accent-ink); }
    .work { display: flex; gap: 16px; align-items: flex-start; }
    .stage { position: relative; background: #fff; border: 1px solid var(--line); touch-action: none; user-select: none; flex: none; }
    .no-picture { position: absolute; left: 8px; bottom: 6px; font-size: 12px; pointer-events: none; }
    .panel { flex: 1; min-width: 200px; max-width: 280px; display: flex; flex-direction: column; gap: 12px; }
    /* Outlines only, so the printed words of the cheque picture stay readable through the boxes. */
    .box {
      position: absolute; padding: 0; margin: 0; font: inherit; cursor: move;
      background: transparent; border: 1px solid var(--accent); border-radius: 2px;
    }
    .box:hover { background: rgba(15, 92, 77, 0.06); }
    .box.selected { background: rgba(15, 92, 77, 0.06); outline: 2px solid var(--accent); z-index: 2; }
    .box.off { border-style: dashed; border-color: var(--ink-soft); background: transparent; }
    /* A box's name shows while it is pointed at or selected, or for every box when the owner asks for them. */
    .tag {
      position: absolute; left: 0; top: -15px; font-size: 10px; line-height: 14px; padding: 0 4px; white-space: nowrap;
      background: var(--accent); color: var(--accent-ink); border-radius: 2px 2px 0 0; pointer-events: none; opacity: 0;
    }
    .box:hover .tag, .box.selected .tag, .box:focus-visible .tag, .names .tag { opacity: 1; }
    .box:hover, .box:focus-visible { z-index: 3; }
    .box.off .tag { background: var(--ink-soft); }
    .grip { position: absolute; right: -5px; bottom: -5px; width: 10px; height: 10px; background: var(--surface); border: 1px solid var(--accent); cursor: nwse-resize; }
    .date-cells { position: absolute; inset: 0; display: grid; grid-template-columns: repeat(8, 1fr); pointer-events: none; }
    .date-cells span + span { border-left: 1px dashed var(--accent); opacity: 0.65; }
    .box.off .date-cells span + span { border-color: var(--ink-soft); }
    .dims { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .test-print { display: flex; flex-direction: column; gap: 4px; align-items: flex-end; max-width: 420px; text-align: right; }
  `,
})
export class LayoutEditor implements OnInit {
  readonly id = input.required<string>();

  private readonly api = inject(LayoutsApi);
  private readonly http = inject(HttpClient);
  private readonly printer = inject(PrintService);
  private readonly measure = inject(TextMeasure);

  protected readonly fonts = FONTS;
  protected readonly dateCells = [0, 1, 2, 3, 4, 5, 6, 7];
  /** The printed designs a layout can show behind its front, and a plain leaf. */
  protected readonly designs = [...READY_LAYOUTS.map(({ key, name }) => ({ key, name })), { key: NO_DESIGN, name: 'None (plain leaf)' }];
  protected readonly layout = signal<Layout | null>(null);
  protected readonly side = signal<Side>('front');
  protected readonly selectedKey = signal<string | null>(null);
  protected readonly showSample = signal(false);
  protected readonly showNames = signal(false);
  protected readonly dirty = signal(false);
  protected readonly saving = signal(false);
  protected readonly savedNote = signal(false);
  protected readonly error = signal('');
  protected readonly cropUrl = signal<string | null>(null);
  protected readonly cropSide = signal<Side>('front');
  protected readonly cropMime = signal<'image/jpeg' | 'image/png'>('image/jpeg');
  private readonly settings = signal<Settings>(defaultSettings(''));
  private readonly stamp = signal(0);
  private active: { key: string; mode: 'move' | 'resize'; startX: number; startY: number; from: FieldBox } | null = null;

  /** Screen pixels per millimetre, so a standard leaf is about 860 px wide. */
  protected readonly pxPerMm = computed(() => {
    const l = this.layout();
    return l ? Math.min(5, Math.round((860 / l.widthMm) * 100) / 100) : 4;
  });
  protected readonly fields = computed(() => this.layout()?.[this.side()] ?? []);
  protected readonly selected = computed(() => this.fields().find((f) => f.key === this.selectedKey()) ?? null);
  protected readonly hasPicture = computed(() => {
    const l = this.layout();
    return !!l && (this.side() === 'front' ? l.hasFrontImage : l.hasBackImage);
  });
  protected readonly imageUrl = computed(() => {
    const l = this.layout();
    return l && this.hasPicture() ? this.api.imageUrl(l.id, this.side(), this.stamp()) : null;
  });
  /** The leaf's printed lines, drawn behind the front while there is no picture of it. */
  protected readonly design = computed(() => {
    const l = this.layout();
    return l && this.side() === 'front' && !this.hasPicture() ? chequeDesign(l.design) : null;
  });
  protected readonly sampleItems = computed<PrintItem[]>(() => (this.showSample() ? this.buildSample(true) : []));

  ngOnInit(): void {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [layout, settings] = await Promise.all([
        this.api.get(Number(this.id())),
        firstValueFrom(this.http.get<Settings>('/api/settings')),
      ]);
      this.layout.set(layout);
      this.settings.set(settings);
    } catch (err) {
      this.error.set(errorMessage(err, 'This layout could not be opened.'));
    }
  }

  /** True while the screen holds changes the server has not been given. Asked before the user leaves. */
  hasUnsavedChanges(): boolean {
    return this.dirty();
  }

  protected label(key: string): string {
    return FIELD_LABELS[key] ?? key;
  }

  protected limit(value: number, min: number, max: number, fallback: number): number {
    return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : fallback;
  }

  protected showSide(side: Side): void {
    this.side.set(side);
    this.selectedKey.set(null);
  }

  protected patch(change: Partial<Layout>): void {
    const l = this.layout();
    if (!l) return;
    this.layout.set({ ...l, ...change });
    this.dirty.set(true);
    this.savedNote.set(false);
  }

  protected patchField(key: string, change: Partial<FieldBox>): void {
    const l = this.layout();
    if (!l) return;
    const side = this.side();
    this.patch({ [side]: l[side].map((f) => (f.key === key ? { ...f, ...change } : f)) });
  }

  protected setEnabled(field: FieldBox, enabled: boolean): void {
    this.patchField(field.key, { enabled });
  }

  protected minWidth(key: string): number {
    const l = this.layout();
    return Math.min(key === 'date' ? 16 : 2, l?.widthMm ?? 16);
  }

  protected cellWidth(field: FieldBox): number {
    return Math.round((field.wMm / 8) * 100) / 100;
  }

  protected setBox(field: FieldBox, change: Partial<Pick<FieldBox, 'xMm' | 'yMm' | 'wMm' | 'hMm'>>): void {
    const l = this.layout();
    if (!l) return;
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const minW = this.minWidth(field.key);
    const wMm = round2(this.limit(change.wMm ?? field.wMm, minW, l.widthMm, field.wMm));
    const hMm = round2(this.limit(change.hMm ?? field.hMm, 2, l.heightMm, field.hMm));
    const xMm = round2(this.limit(change.xMm ?? field.xMm, 0, l.widthMm - wMm, field.xMm));
    const yMm = round2(this.limit(change.yMm ?? field.yMm, 0, l.heightMm - hMm, field.yMm));
    const clamped = clampBox({ ...field, xMm, yMm, wMm, hMm }, l.widthMm, l.heightMm);
    this.patchField(field.key, { xMm: clamped.xMm, yMm: clamped.yMm, wMm: clamped.wMm, hMm: clamped.hMm });
  }

  protected setAlign(key: string, value: string): void {
    if (value === 'left' || value === 'center' || value === 'right') this.patchField(key, { align: value });
  }

  /** A new leaf size keeps every box where it is, pulled back onto the leaf if it would fall off. */
  protected resize(widthMm: number, heightMm: number): void {
    const l = this.layout();
    if (!l) return;
    const w = this.limit(widthMm, 50, 400, l.widthMm);
    const h = this.limit(heightMm, 30, 300, l.heightMm);
    this.patch({
      widthMm: w,
      heightMm: h,
      front: l.front.map((f) => clampBox(f, w, h)),
      back: l.back.map((f) => clampBox(f, w, h)),
    });
  }

  protected nudgeAll(dx: number, dy: number): void {
    const l = this.layout();
    if (!l) return;
    this.patch({
      offsetXMm: this.limit(l.offsetXMm + dx * STEP_MM, -20, 20, l.offsetXMm),
      offsetYMm: this.limit(l.offsetYMm + dy * STEP_MM, -20, 20, l.offsetYMm),
    });
  }

  protected nudgeField(event: KeyboardEvent, field: FieldBox): void {
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const move = moves[event.key];
    const l = this.layout();
    if (!move || !l) return;
    event.preventDefault();
    this.selectedKey.set(field.key);
    const current = this.fields().find((f) => f.key === field.key) ?? field;
    if (event.shiftKey) {
      const minW = this.minWidth(field.key);
      const wMm = Math.min(Math.max(minW, current.wMm + move[0] * STEP_MM), l.widthMm - current.xMm);
      const hMm = Math.min(Math.max(2, current.hMm + move[1] * STEP_MM), l.heightMm - current.yMm);
      this.patchField(field.key, { wMm: Math.round(wMm * 100) / 100, hMm: Math.round(hMm * 100) / 100 });
      return;
    }
    const moved = clampBox(
      { ...current, xMm: current.xMm + move[0] * STEP_MM, yMm: current.yMm + move[1] * STEP_MM }, l.widthMm, l.heightMm,
    );
    this.patchField(field.key, { xMm: moved.xMm, yMm: moved.yMm });
  }

  protected startDrag(event: PointerEvent, field: FieldBox, mode: 'move' | 'resize'): void {
    event.stopPropagation();
    // The box keeps receiving the pointer until the button is released, so the drag also ends when that happens outside the cheque.
    (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
    this.selectedKey.set(field.key);
    this.active = { key: field.key, mode, startX: event.clientX, startY: event.clientY, from: { ...field } };
  }

  protected drag(event: PointerEvent): void {
    const a = this.active;
    const l = this.layout();
    if (!a || !l) return;
    const dx = snapMm(event.clientX - a.startX, this.pxPerMm());
    const dy = snapMm(event.clientY - a.startY, this.pxPerMm());
    if (dx === 0 && dy === 0) return;
    if (a.mode === 'resize') {
      const minW = this.minWidth(a.key);
      const wMm = Math.round(Math.min(Math.max(minW, a.from.wMm + dx), l.widthMm - a.from.xMm) * 100) / 100;
      const hMm = Math.round(Math.min(Math.max(2, a.from.hMm + dy), l.heightMm - a.from.yMm) * 100) / 100;
      this.patchField(a.key, { wMm, hMm });
      return;
    }
    const { xMm, yMm, wMm, hMm } = clampBox({ ...a.from, xMm: a.from.xMm + dx, yMm: a.from.yMm + dy }, l.widthMm, l.heightMm);
    this.patchField(a.key, { xMm, yMm, wMm, hMm });
  }

  protected endDrag(): void {
    this.active = null;
  }

  protected chooseFile(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    if (file.type !== 'image/png' && file.type !== 'image/jpeg') {
      this.error.set('Choose a JPEG or PNG picture.');
      return;
    }
    this.error.set('');
    this.cropSide.set(this.side());
    this.cropMime.set(file.type === 'image/png' ? 'image/png' : 'image/jpeg');
    this.cropUrl.set(URL.createObjectURL(file));
  }

  protected closeCrop(): void {
    const url = this.cropUrl();
    if (url) URL.revokeObjectURL(url);
    this.cropUrl.set(null);
  }

  protected async upload(picture: Blob): Promise<void> {
    const l = this.layout();
    if (!l) return;
    if (picture.size > MAX_PICTURE_BYTES) {
      this.error.set('That picture is larger than 10 MB. Crop closer to the cheque or use a smaller scan.');
      return;
    }
    const side = this.cropSide();
    try {
      await this.api.uploadImage(l.id, side, picture);
      const current = this.layout() ?? l;
      this.layout.set({ ...current, ...(side === 'front' ? { hasFrontImage: true } : { hasBackImage: true }) });
      this.stamp.update((n) => n + 1);
      this.closeCrop();
    } catch (err) {
      this.error.set(errorMessage(err, 'The picture could not be uploaded.'));
    }
  }

  /** Resolves to true when the layout is saved. */
  protected async save(): Promise<boolean> {
    const l = this.layout();
    if (!l || this.saving()) return false;
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await this.api.save(l);
      this.layout.set({ ...saved, hasFrontImage: l.hasFrontImage, hasBackImage: l.hasBackImage });
      this.dirty.set(false);
      this.savedNote.set(true);
      return true;
    } catch (err) {
      this.error.set(errorMessage(err, 'The layout could not be saved.'));
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  /** Prints made-up details with an outline around every field. The cheque picture is not part of it. */
  protected async testPrint(): Promise<void> {
    // What is tested must be what the real print will use, so unsaved changes are saved first.
    if (this.dirty() && !(await this.save())) return;
    const l = this.layout();
    if (!l) return;
    await this.printer.print([{ widthMm: l.widthMm, heightMm: l.heightMm, font: l.font, items: this.buildSample(false), outlines: true }]);
  }

  /** Sample details for this side. On screen they sit on the boxes; on paper the fine adjustment is added. */
  private buildSample(forScreen: boolean): PrintItem[] {
    const l = this.layout();
    if (!l) return [];
    return buildPrintItems({
      cheque: sampleCheque(), layout: l, settings: this.settings(), side: this.side(),
      measureMm: this.measure.measureFor(l.font), forScreen,
    }).items;
  }
}
