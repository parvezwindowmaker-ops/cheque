import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { READY_LAYOUTS, buildPrintItems, chequeDesign, defaultSettings, sampleCheque, type Layout, type PrintItem, type Settings } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { ChequeCanvas } from '../print/cheque-canvas';
import { TextMeasure } from '../print/text-measure';
import { LayoutsApi } from './layouts-api';

@Component({
  selector: 'cl-layout-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, ChequeCanvas],
  template: `
    <div class="page-head"><h1>Cheque layouts</h1></div>
    <p class="muted">A layout tells ChequeLeaf where each detail goes on one kind of cheque leaf. A new layout starts at the standard Indian cheque size (202 × 92 mm), either with the standard positions or with positions measured on an SBI, HDFC or ICICI leaf. Open it to move the fields or add a picture of your own cheque, and add one for each bank or account you issue cheques from.</p>
    @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }

    <form class="card stack" [formGroup]="form" (ngSubmit)="add()" style="margin: 16px 0">
      <div class="row">
        <label class="field"><span>Start from</span>
          <select data-test="template" formControlName="template">
            @for (t of templates; track t.key) { <option [value]="t.key">{{ t.name }}</option> }
          </select>
        </label>
        <label class="field grow"><span>Name of the new layout</span>
          <input type="text" data-test="new-name" formControlName="name" placeholder="For example: HDFC current account" maxlength="60" />
        </label>
        <button class="btn btn-primary" type="submit" data-test="add-layout" [disabled]="name.invalid || busy()" style="align-self: flex-end">Add layout</button>
      </div>
      <span class="muted template-note" data-test="template-note">{{ templateNote() }}</span>
    </form>

    <div class="table-wrap">
      @if (layouts().length === 0) {
        <div class="empty">No layouts yet. Add one above: it starts at the standard cheque size with every field placed.</div>
      } @else {
        <table class="data">
          <thead><tr><th>Preview</th><th>Name</th><th>Leaf size</th><th>Picture</th><th></th></tr></thead>
          <tbody>
            @for (l of layouts(); track l.id) {
              <tr>
                <td class="preview-cell">
                  <a class="preview" data-test="preview" [routerLink]="['/layouts', l.id]" [attr.aria-label]="'Open ' + l.name">
                    <cl-cheque-canvas
                      [widthMm]="l.widthMm" [heightMm]="l.heightMm" [font]="l.font" [unit]="previewUnit(l)"
                      [imageUrl]="l.hasFrontImage ? api.imageUrl(l.id, 'front') : null" [design]="designOf(l)" [items]="previews().get(l.id) ?? []"
                    />
                  </a>
                </td>
                <td><a [routerLink]="['/layouts', l.id]">{{ l.name }}</a>
                  @if (l.isDefault) { <span class="badge badge-ok">Default</span> }
                </td>
                <td class="mono">{{ l.widthMm }} × {{ l.heightMm }} mm</td>
                <td>{{ l.hasFrontImage ? 'Uploaded' : 'Not uploaded' }}</td>
                <td><div class="row row-end">
                  <a class="btn btn-small" [routerLink]="['/layouts', l.id]">Open</a>
                  @if (!l.isDefault) {
                    <button class="btn btn-small" type="button" (click)="makeDefault(l)">Make default</button>
                  }
                  <button class="btn btn-small btn-danger" type="button" (click)="remove(l)">Delete</button>
                </div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>
  `,
  styles: `
    .template-note { font-size: 12px; }
    .preview-cell { width: 276px; }
    .preview { display: block; width: max-content; border: 1px solid var(--line); background: #fff; color: #000; text-decoration: none; overflow: hidden; }
    .preview:hover { border-color: var(--accent); }
  `,
})
export class LayoutList implements OnInit {
  protected readonly api = inject(LayoutsApi);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly measure = inject(TextMeasure);
  private readonly settings = signal<Settings>(defaultSettings(''));

  protected readonly layouts = signal<Layout[]>([]);
  protected readonly error = signal('');
  protected readonly busy = signal(false);
  // The form must be bound with [formGroup]: without it nothing handles the submit and the browser reloads the page.
  protected readonly form = inject(NonNullableFormBuilder).group({
    template: ['standard'],
    name: ['', [Validators.required, Validators.pattern(/\S/)]],
  });
  protected readonly name = this.form.controls.name;

  /** The ready-made layouts a new one can start from: the standard positions first, then the measured bank leaves. */
  protected readonly templates = READY_LAYOUTS;
  private readonly template = signal('standard');
  protected readonly templateNote = computed(() => this.templates.find((t) => t.key === this.template())?.note ?? '');

  constructor() {
    this.form.controls.template.valueChanges.pipe(takeUntilDestroyed()).subscribe((key) => this.templateChosen(key));
  }

  /** Made-up details drawn on each layout, so the list shows where a cheque's details will land. */
  protected readonly previews = computed(() => {
    const settings = this.settings();
    const map = new Map<number, PrintItem[]>();
    for (const layout of this.layouts()) {
      map.set(layout.id, buildPrintItems({
        cheque: sampleCheque(), layout, settings, side: 'front', measureMm: this.measure.measureFor(layout.font), forScreen: true,
      }).items);
    }
    return map;
  });

  ngOnInit(): void {
    void this.reload();
    void this.loadSettings();
  }

  /** The printed lines of the layout's leaf, drawn in the preview while it has no picture. */
  protected designOf(layout: Layout) {
    return chequeDesign(layout.design);
  }

  /** The length of one millimetre in the preview, so every leaf is drawn about 260 pixels wide. */
  protected previewUnit(layout: Layout): string {
    return `${Math.round((260 / layout.widthMm) * 1000) / 1000}px`;
  }

  /** The previews use the account's own start and end marks. Without them they fall back to the standard ones. */
  private async loadSettings(): Promise<void> {
    try {
      this.settings.set(await firstValueFrom(this.http.get<Settings>('/api/settings')));
    } catch {
      // The list is still usable; only the preview marks may differ.
    }
  }

  private async reload(): Promise<void> {
    try {
      this.layouts.set(await this.api.list());
    } catch (err) {
      this.error.set(errorMessage(err));
    }
  }

  /**
   * Picking a bank names the layout after it, unless a name of the user's own is already typed in. Going back to the
   * standard positions takes away a bank name that was filled in this way.
   */
  private templateChosen(key: string): void {
    const before = this.templates.find((t) => t.key === this.template());
    const chosen = this.templates.find((t) => t.key === key);
    this.template.set(chosen?.key ?? 'standard');
    const typed = this.name.value.trim();
    const filledByUs = typed === '' || (before !== undefined && before.key !== 'standard' && typed === before.name);
    if (!filledByUs) return;
    this.name.setValue(chosen && chosen.key !== 'standard' ? chosen.name : '');
  }

  protected async add(): Promise<void> {
    if (this.name.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const created = await this.api.create(this.name.value.trim(), this.form.controls.template.value);
      await this.router.navigate(['/layouts', created.id]);
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }

  protected async makeDefault(layout: Layout): Promise<void> {
    await this.act(() => this.api.setDefault(layout.id));
  }

  protected async remove(layout: Layout): Promise<void> {
    if (!confirm(`Delete the layout "${layout.name}"? Its cheque picture is deleted too.`)) return;
    await this.act(() => this.api.remove(layout.id));
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.error.set('');
    try {
      await work();
    } catch (err) {
      this.error.set(errorMessage(err)); // for example: the layout is still used by cheques
    }
    await this.reload();
  }
}
