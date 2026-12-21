import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  buildPrintItems, chequeDesign, defaultSettings, formatFigures,
  type Cheque, type Layout, type PrintWarning, type Settings,
} from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { LayoutsApi, type Side } from '../layouts/layouts-api';
import { ChequesApi } from '../register/cheques-api';
import { showDate } from '../register/today';
import { AdjustLayout } from './adjust-layout';
import { ChequeCanvas } from './cheque-canvas';
import { batchOrder, canPrintBack, nextUnprinted, resolveLayout } from './print-job';
import { PrintPage, PrintService } from './print-service';
import { TextMeasure } from './text-measure';

const WARNINGS: Record<PrintWarning, string> = {
  words_overflow: 'Amount in words does not fit. Reduce its font size in the layout.',
  payee_overflow: 'Payee name may run past its box.',
  figures_overflow: 'Amount in figures may run past its box.',
};

@Component({
  selector: 'cl-print-screen',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ChequeCanvas, AdjustLayout],
  template: `
    <div class="page-head"><h1>Print cheques</h1></div>
    @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }
    @if (loaded() && layouts().length === 0) {
      <div class="notice notice-warn" style="margin-bottom: 12px">
        There is no cheque layout to print with. <a routerLink="/layouts">Create a cheque layout first</a>.
      </div>
    }

    <div class="split">
      <section class="list card" aria-label="Cheques">
        <form class="row" (submit)="search($event, q.value)">
          <input type="search" #q placeholder="Search party or cheque number" aria-label="Search party or cheque number" />
        </form>
        <label class="check">
          <input type="checkbox" [checked]="unprintedOnly()" #only (change)="setUnprintedOnly(only.checked)" /> Not printed only
        </label>
        @if (cheques().length === 0) {
          <p class="muted">{{ unprintedOnly() ? 'No cheques are waiting to be printed.' : 'No cheques found.' }}</p>
        }
        <ul>
          @for (c of cheques(); track c.id) {
            <li [class.current]="c.id === selectedId()">
              <input type="checkbox" [attr.data-tick]="c.id" [checked]="ticked().has(c.id)" [disabled]="c.status === 'cancelled'"
                (change)="toggle(c.id)" [attr.aria-label]="'Include ' + c.partyName + ' in a batch'" />
              <button type="button" class="entry" [attr.data-id]="c.id" [attr.aria-current]="c.id === selectedId() ? 'true' : null"
                (click)="select(c.id)">
                <span class="line">
                  <span class="who">{{ c.partyName }}</span>
                  <span class="what mono">₹{{ figures(c.amountPaise) }}</span>
                </span>
                <span class="meta muted">{{ showDate(c.date) }}@if (c.chequeNo) { · {{ c.chequeNo }} }
                  @if (c.status !== 'not_printed') { · {{ c.status === 'printed' ? 'Printed' : 'Cancelled' }} }
                </span>
              </button>
            </li>
          }
        </ul>
        @if (total() > cheques().length) {
          <p class="muted">Showing {{ cheques().length }} of {{ total() }}. Search to find the others.</p>
        }
        <div class="row">
          <button class="btn btn-small" type="button" data-test="previous" [disabled]="!canStep(-1)" (click)="step(-1)">‹ Previous</button>
          <button class="btn btn-small" type="button" data-test="next" [disabled]="!canStep(1)" (click)="step(1)">Next ›</button>
        </div>
      </section>

      <section class="work" aria-label="Preview">
        @if (asking(); as ids) {
          <div class="notice ask" role="alertdialog" aria-label="Did it print correctly?">
            <strong>Did {{ ids.length === 1 ? 'it' : 'they' }} print correctly?</strong>
            <span class="grow"></span>
            <button class="btn btn-primary" type="button" data-test="yes" [disabled]="busy()" (click)="confirmPrinted(ids)">
              Yes, mark as printed
            </button>
            <button class="btn" type="button" data-test="no" (click)="asking.set(null)">No</button>
          </div>
        }

        @if (selected(); as c) {
          @if (layout(); as l) {
            <div class="row" style="margin-bottom: 8px">
              <strong>{{ c.partyName }}</strong>
              <span class="muted">Layout: {{ l.name }}</span>
              <span class="grow"></span>
              @if (!adjusting()) {
                <button class="btn btn-small" type="button" data-test="adjust" (click)="adjusting.set(true)">Adjust position</button>
              }
              @if (backAllowed()) {
                <div class="switch" role="group" aria-label="Side shown">
                  <button type="button" [class.on]="side() === 'front'" (click)="side.set('front')">Front</button>
                  <button type="button" [class.on]="side() === 'back'" (click)="side.set('back')">Back</button>
                </div>
              }
            </div>
            @if (adjusting()) {
              <cl-adjust-layout
                [layout]="l" [cheque]="c" [settings]="settings()" [unit]="pxPerMm()" [side]="shownSide()" [imageUrl]="imageUrl()"
                (saved)="positionsSaved($event)" (pictureChanged)="pictureAdded(l.id, $event)" (closed)="adjusting.set(false)"
              />
            } @else {
              <div class="preview">
                <cl-cheque-canvas
                  [widthMm]="l.widthMm" [heightMm]="l.heightMm" [font]="l.font" [unit]="pxPerMm() + 'px'"
                  [imageUrl]="imageUrl()" [design]="design()" [items]="job().items"
                />
              </div>
              @if (!imageUrl()) {
                <div class="row" style="margin-top: 8px">
                  <span class="muted">No picture of your cheque in this layout yet.</span>
                  <button class="btn btn-small" type="button" data-test="add-picture" (click)="adjusting.set(true)">Add a picture</button>
                </div>
              }
            }
            @for (w of job().warnings; track w) {
              <div class="notice" [class.notice-error]="w === 'words_overflow'" [class.notice-warn]="w !== 'words_overflow'" style="margin-top: 8px">
                {{ warningText(w) }}
                @if (w === 'words_overflow') { <a [routerLink]="['/layouts', l.id]">Open the layout</a> }
              </div>
            }
            @if (c.status === 'cancelled') {
              <div class="notice notice-warn" style="margin-top: 8px">This cheque is cancelled and cannot be printed.</div>
            }
          }
        } @else if (loaded()) {
          <p class="muted">Select a cheque on the left to see it here.</p>
        }

        <div class="row actions">
          <button class="btn btn-primary" type="button" data-test="print" [disabled]="!canPrint()" (click)="printOne('front')">Print</button>
          @if (backAllowed()) {
            <button class="btn" type="button" data-test="print-back" [disabled]="!canPrintBackNow()" (click)="printOne('back')">Print back</button>
          }
          @if (selected(); as cur) {
            @if (cur.status === 'not_printed' && !asking() && !adjusting()) {
              <button class="btn" type="button" data-test="mark-printed" [disabled]="busy()" (click)="confirmPrinted([cur.id])">
                Mark as printed
              </button>
            }
          }
          <button class="btn" type="button" data-test="print-selected" [disabled]="!!batchProblem() || ticked().size === 0 || adjusting()" (click)="printBatch()">
            Print selected ({{ ticked().size }})
          </button>
          <span class="grow"></span>
          @if (adjusting()) {
            <span class="muted">Save or cancel the new positions before printing.</span>
          } @else {
            <span class="muted">Print at 100% (Actual size), margins None. Only the details are printed, not the picture.</span>
          }
        </div>
        @if (batchProblem(); as problem) { <div class="notice notice-warn" style="margin-top: 8px">{{ problem }}</div> }
      </section>
    </div>
  `,
  styles: `
    .split { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 16px; align-items: start; }
    .list { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
    ul { list-style: none; margin: 0; padding: 0; max-height: 62vh; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
    li { display: flex; align-items: center; gap: 6px; border-radius: var(--radius); padding-left: 6px; }
    li.current { background: var(--accent-soft); }
    .entry { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: stretch; text-align: left; font: inherit; color: inherit; background: none; border: 0; padding: 7px 6px; cursor: pointer; }
    .line { display: flex; gap: 8px; justify-content: space-between; width: 100%; }
    .who { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .what { flex: none; }
    .meta { display: block; font-size: 12px; }
    .preview { background: #fff; border: 1px solid var(--line); display: inline-block; max-width: 100%; overflow: auto; }
    .actions { margin-top: 14px; }
    .ask { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; border-color: var(--accent); background: var(--accent-soft); }
    .switch { display: inline-flex; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; }
    .switch button { font: inherit; font-weight: 500; border: 0; background: var(--surface); padding: 5px 12px; cursor: pointer; color: var(--ink); }
    .switch button.on { background: var(--accent); color: var(--accent-ink); }
  `,
})
export class PrintScreen implements OnInit {
  /** Set from the address (?id=7) to open on one cheque. */
  readonly id = input<string | undefined>(undefined);

  private readonly api = inject(ChequesApi);
  private readonly layoutsApi = inject(LayoutsApi);
  private readonly http = inject(HttpClient);
  private readonly printer = inject(PrintService);
  private readonly measure = inject(TextMeasure);

  protected readonly cheques = signal<Cheque[]>([]);
  protected readonly total = signal(0);
  protected readonly layouts = signal<Layout[]>([]);
  protected readonly selectedId = signal<number | null>(null);
  protected readonly ticked = signal<ReadonlySet<number>>(new Set());
  protected readonly unprintedOnly = signal(true);
  protected readonly side = signal<Side>('front');
  /** The cheques just sent to the printer, while the user is asked whether they came out right. */
  protected readonly asking = signal<number[] | null>(null);
  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  /** True while the details are being moved on the cheque picture. Nothing is printed until that is saved or cancelled. */
  protected readonly adjusting = signal(false);
  protected readonly settings = signal<Settings>(defaultSettings(''));
  private readonly query = signal('');
  /** Changes when a picture is uploaded, so the browser fetches the new one. */
  private readonly stamp = signal(0);
  private readonly adjuster = viewChild(AdjustLayout);

  protected readonly figures = formatFigures;
  protected readonly showDate = showDate;

  protected readonly selected = computed(() => this.cheques().find((c) => c.id === this.selectedId()) ?? null);
  protected readonly layout = computed(() => {
    const c = this.selected();
    return c ? resolveLayout(c, this.layouts()) : null;
  });
  protected readonly backAllowed = computed(() => {
    const c = this.selected();
    const l = this.layout();
    return !!c && !!l && canPrintBack(c, l);
  });
  protected readonly pxPerMm = computed(() => {
    const l = this.layout();
    return l ? Math.min(5, Math.round((780 / l.widthMm) * 100) / 100) : 4;
  });
  /** The back is shown only for a cheque that has one to print. */
  protected readonly shownSide = computed<Side>(() => (this.backAllowed() ? this.side() : 'front'));
  protected readonly imageUrl = computed(() => {
    const l = this.layout();
    const side = this.shownSide();
    if (!l || !(side === 'front' ? l.hasFrontImage : l.hasBackImage)) return null;
    return this.layoutsApi.imageUrl(l.id, side, this.stamp());
  });
  /** The leaf's printed lines, shown behind the front while the layout has no picture. */
  protected readonly design = computed(() => (this.shownSide() === 'front' ? chequeDesign(this.layout()?.design ?? 'none') : null));
  /** What would be printed for the selected cheque and the side being shown. */
  protected readonly job = computed(() => {
    const c = this.selected();
    const l = this.layout();
    if (!c || !l) return { items: [], warnings: [] as PrintWarning[], blocked: false };
    return this.build(c, l, this.shownSide(), true);
  });
  protected readonly canPrint = computed(() => {
    const c = this.selected();
    const l = this.layout();
    return !!c && !!l && c.status !== 'cancelled' && !this.build(c, l, 'front').blocked && !this.busy() && !this.adjusting();
  });
  /** The back carries the beneficiary's details, so a cancelled cheque's back is not printed either. */
  protected readonly canPrintBackNow = computed(() => {
    const c = this.selected();
    return this.backAllowed() && !!c && c.status !== 'cancelled' && !this.busy() && !this.adjusting();
  });
  /** Why the ticked cheques cannot be printed together, or '' when they can. */
  protected readonly batchProblem = computed(() => {
    const chosen = this.cheques().filter((c) => this.ticked().has(c.id));
    if (chosen.length === 0) return '';
    if (this.layouts().length === 0) return 'Create a cheque layout first.';
    const used = new Set(chosen.map((c) => resolveLayout(c, this.layouts())?.id));
    if (used.size > 1) return 'Select cheques that use the same layout. Each layout is a different cheque book.';
    const layout = resolveLayout(chosen[0], this.layouts())!;
    const stuck = chosen.find((c) => this.build(c, layout, 'front').blocked);
    return stuck ? `The amount in words for ${stuck.partyName} does not fit. Reduce its font size in the layout.` : '';
  });

  ngOnInit(): void {
    void this.start();
  }

  private async start(): Promise<void> {
    try {
      const [layouts, settings] = await Promise.all([
        this.layoutsApi.list(),
        firstValueFrom(this.http.get<Settings>('/api/settings')),
        this.reload(),
      ]);
      this.layouts.set(layouts);
      this.settings.set(settings);
      const wanted = Number(this.id());
      if (wanted && !this.cheques().some((c) => c.id === wanted)) {
        // Asked for by address but not on this page of the list (for example already printed): fetch it alone.
        try {
          const one = await this.api.get(wanted);
          this.cheques.update((list) => [one, ...list]);
        } catch {
          // it no longer exists; the list is shown as usual
        }
      }
      this.selectedId.set(this.cheques().some((c) => c.id === wanted) ? wanted : this.cheques()[0]?.id ?? null);
    } catch (err) {
      this.error.set(errorMessage(err, 'The cheques could not be loaded.'));
    } finally {
      this.loaded.set(true);
    }
  }

  private async reload(): Promise<void> {
    const result = await this.api.list({ q: this.query(), status: this.unprintedOnly() ? 'not_printed' : '' });
    this.cheques.set(result.items);
    this.total.set(result.total);
    const present = new Set(result.items.map((c) => c.id));
    this.ticked.update((set) => new Set([...set].filter((id) => present.has(id))));
  }

  private async refresh(selectId: number | null): Promise<void> {
    try {
      await this.reload();
    } catch (err) {
      this.error.set(errorMessage(err));
    }
    const list = this.cheques();
    this.selectedId.set(list.some((c) => c.id === selectId) ? selectId : list[0]?.id ?? null);
    if (this.selectedId() === null) this.adjusting.set(false);
  }

  /** True while details have been moved on the cheque and not saved, or a print is waiting to be confirmed. */
  hasUnsavedChanges(): boolean {
    return (this.adjuster()?.hasUnsavedChanges() ?? false) || this.asking() !== null;
  }

  unsavedMessage(): string {
    return this.asking() !== null
      ? 'You have not confirmed whether the cheque printed correctly (it is still marked "Not printed"). Leave without marking it printed?'
      : 'The new positions are not saved. Leave without saving them?';
  }

  protected positionsSaved(saved: Layout): void {
    this.layouts.update((list) => list.map((l) => (l.id === saved.id ? saved : l)));
    this.adjusting.set(false);
  }

  protected pictureAdded(layoutId: number, side: Side): void {
    const change = side === 'front' ? { hasFrontImage: true } : { hasBackImage: true };
    this.layouts.update((list) => list.map((l) => (l.id === layoutId ? { ...l, ...change } : l)));
    this.stamp.update((n) => n + 1);
  }

  /** `forScreen` leaves out the layout's fine adjustment, which only corrects where the printer puts the page. */
  private build(cheque: Cheque, layout: Layout, side: Side, forScreen = false) {
    return buildPrintItems({
      cheque, layout, settings: this.settings(), side, measureMm: this.measure.measureFor(layout.font), forScreen,
    });
  }

  private page(cheque: Cheque, layout: Layout, side: Side): PrintPage {
    // Text and positions only. The cheque picture has no place in a page.
    return { widthMm: layout.widthMm, heightMm: layout.heightMm, font: layout.font, items: this.build(cheque, layout, side).items, outlines: false };
  }

  protected warningText(w: PrintWarning): string {
    return WARNINGS[w];
  }

  protected select(id: number): void {
    if (this.adjusting()) {
      // The positions belong to the layout, so they stay on screen for another cheque of the same layout.
      const next = this.cheques().find((c) => c.id === id);
      const sameLayout = !!next && resolveLayout(next, this.layouts())?.id === this.layout()?.id;
      if (!sameLayout) {
        if (this.hasUnsavedChanges() && !confirm('The new positions are not saved. Leave without saving them?')) return;
        this.adjusting.set(false);
      }
    }
    this.selectedId.set(id);
    this.side.set('front');
  }

  protected toggle(id: number): void {
    this.ticked.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected canStep(by: number): boolean {
    const list = this.cheques();
    const at = list.findIndex((c) => c.id === this.selectedId());
    return at >= 0 && at + by >= 0 && at + by < list.length;
  }

  protected step(by: number): void {
    if (!this.canStep(by)) return;
    const list = this.cheques();
    this.select(list[list.findIndex((c) => c.id === this.selectedId()) + by].id);
  }

  protected search(event: Event, text: string): void {
    event.preventDefault();
    this.query.set(text.trim());
    void this.refresh(this.selectedId());
  }

  protected setUnprintedOnly(on: boolean): void {
    this.unprintedOnly.set(on);
    void this.refresh(this.selectedId());
  }

  protected async printOne(side: Side): Promise<void> {
    const c = this.selected();
    const l = this.layout();
    if (!c || !l || !(side === 'front' ? this.canPrint() : this.canPrintBackNow())) return;
    await this.printer.print([this.page(c, l, side)]);
    // The back carries no status of its own; only the front is confirmed.
    if (side === 'front') this.asking.set([c.id]);
  }

  protected async printBatch(): Promise<void> {
    if (this.batchProblem() || this.adjusting()) return;
    const chosen = batchOrder(this.cheques().filter((c) => this.ticked().has(c.id) && c.status !== 'cancelled'));
    if (chosen.length === 0) return;
    const layout = resolveLayout(chosen[0], this.layouts());
    if (!layout) return;
    await this.printer.print(chosen.map((c) => this.page(c, layout, 'front')));
    this.asking.set(chosen.map((c) => c.id));
  }

  protected async confirmPrinted(ids: number[]): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const list = this.cheques();
    const done = new Set(ids);
    const after = nextUnprinted(list.filter((c) => !done.has(c.id) || c.id === ids[ids.length - 1]), ids[ids.length - 1]);
    const next = after ?? list.find((c) => !done.has(c.id) && c.status === 'not_printed') ?? null;
    try {
      const updated = await this.api.markPrinted(ids);
      const byId = new Map(updated.map((c) => [c.id, c]));
      this.cheques.update((cur) => cur.map((c) => byId.get(c.id) ?? c));
      this.asking.set(null);
      this.ticked.set(new Set());
      await this.refresh(next?.id ?? ids[ids.length - 1]);
    } catch (err) {
      this.error.set(errorMessage(err, 'The cheques could not be marked as printed.'));
    } finally {
      this.busy.set(false);
    }
  }
}
