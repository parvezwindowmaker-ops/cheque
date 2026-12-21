import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { formatFigures, isValidIsoDate, postDated, type Cheque, type Layout } from '@chequeleaf/shared';
import { errorMessage } from '../core/errors';
import { LayoutsApi } from '../layouts/layouts-api';
import { ChequeForm, type SavedCheque } from './cheque-form';
import { ChequesApi } from './cheques-api';
import { showDate, todayIso } from './today';

const PAGE_SIZE = 50;
const STATUS: Record<Cheque['status'], string> = { not_printed: 'Not printed', printed: 'Printed', cancelled: 'Cancelled' };

@Component({
  selector: 'cl-register-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink, ChequeForm],
  template: `
    <div class="page-head">
      <h1>Register</h1>
      <a class="btn" data-test="export-excel" [href]="exportUrl()" download title="Download an Excel workbook of all parties with printed cheques">Export Excel</a>
      <a class="btn" routerLink="/upload">Upload a list</a>
      <button class="btn btn-primary" type="button" (click)="newCheque()">New cheque</button>
    </div>

    @if (layoutsLoaded() && layouts().length === 0) {
      <div class="notice notice-warn" style="margin-bottom: 12px">
        Cheques can be recorded now, but printing needs a layout. <a routerLink="/layouts">Create a cheque layout</a>.
      </div>
    }
    @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }
    @if (notice()) { <div class="notice notice-warn" role="status" style="margin-bottom: 12px">{{ notice() }}</div> }

    @if (formOpen()) {
      <div style="margin-bottom: 16px">
        <cl-cheque-form [cheque]="editing()" [layouts]="layouts()" (saved)="onSaved($event)" (closed)="closeForm()" />
      </div>
    }

    <form class="row filters" [formGroup]="filters" (ngSubmit)="search()">
      <label class="field" style="flex: 2 1 220px"><span>Search party or cheque number</span>
        <input type="search" formControlName="q" data-test="search" />
      </label>
      <label class="field"><span>From</span><input type="date" formControlName="from" /></label>
      <label class="field"><span>To</span><input type="date" formControlName="to" /></label>
      <label class="field"><span>Status</span>
        <select formControlName="status">
          <option value="">All</option>
          <option value="not_printed">Not printed</option>
          <option value="printed">Printed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>
      <button class="btn" type="submit">Search</button>
      <button class="btn btn-quiet" type="button" (click)="clearFilters()">Clear</button>
    </form>
    @if (importId()) {
      <p class="muted">Showing the cheques from one uploaded list. <a routerLink="/register">Show all</a></p>
    }

    <div class="table-wrap">
      @if (cheques().length === 0) {
        <div class="empty">{{ filtered() ? 'No cheques match this search.' : 'No cheques yet. Add one with New cheque, or upload a list.' }}</div>
      } @else {
        <table class="data">
          <thead>
            <tr><th>Date</th><th>Party</th><th class="num">Amount, ₹</th><th>Type</th><th>Cheque no.</th><th>Purpose</th><th>Status</th><th></th></tr>
          </thead>
          <tbody>
            @for (c of cheques(); track c.id) {
              <tr [class.cancelled]="c.status === 'cancelled'">
                <td class="nowrap">{{ showDate(c.date) }}
                  @if (flag(c); as f) { <span class="badge badge-warn">{{ f }}</span> }
                </td>
                <td>{{ c.partyName }} @if (c.isRtgs) { <span class="badge">RTGS/NEFT</span> }</td>
                <td class="num mono">{{ figures(c.amountPaise) }}</td>
                <td>{{ c.crossing === 'ac_payee' ? 'A/c Payee' : 'None' }}</td>
                <td class="mono">{{ c.chequeNo }}</td>
                <td>{{ c.purpose }}</td>
                <td><span class="badge" [class.badge-ok]="effectiveStatus(c) === 'printed'" [class.badge-off]="effectiveStatus(c) === 'cancelled'">{{ statusText(c) }}</span></td>
                <td><div class="row row-end nowrap">
                  <button class="btn btn-small btn-quiet" type="button" (click)="edit(c)">Edit</button>
                  @if (effectiveStatus(c) === 'not_printed') {
                    <button class="btn btn-small btn-quiet" type="button" data-test="mark-printed" (click)="markPrinted(c)">Mark printed</button>
                  }
                  @if (effectiveStatus(c) !== 'cancelled') {
                    <a class="btn btn-small" [routerLink]="['/print']" [queryParams]="{ id: c.id }">Print</a>
                    <button class="btn btn-small btn-quiet" type="button" (click)="cancel(c)">Cancel</button>
                  }
                  @if (c.printedAt === null && effectiveStatus(c) !== 'printed') {
                    <button class="btn btn-small btn-quiet btn-danger" type="button" data-test="delete" (click)="remove(c)">Delete</button>
                  }
                </div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>

    @if (total() > pageSize) {
      <div class="row" style="margin-top: 12px">
        <span class="muted">{{ firstShown() }}–{{ lastShown() }} of {{ total() }}</span>
        <button class="btn btn-small" type="button" [disabled]="page() === 1" (click)="goTo(page() - 1)">Previous</button>
        <button class="btn btn-small" type="button" [disabled]="lastShown() >= total()" (click)="goTo(page() + 1)">Next</button>
      </div>
    }
  `,
  styles: `
    .filters { align-items: flex-end; margin-bottom: 12px; }
    .nowrap { white-space: nowrap; flex-wrap: nowrap; }
    tr.cancelled td { color: var(--ink-soft); text-decoration: line-through; }
    tr.cancelled td:last-child, tr.cancelled td:nth-last-child(2) { text-decoration: none; }
  `,
})
export class RegisterPage implements OnInit {
  /** Set from the address (?importId=7) to show the cheques of one uploaded list. */
  readonly importId = input<string | undefined>(undefined);

  private readonly api = inject(ChequesApi);
  private readonly layoutsApi = inject(LayoutsApi);

  protected readonly pageSize = PAGE_SIZE;
  protected readonly cheques = signal<Cheque[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly layouts = signal<Layout[]>([]);
  protected readonly layoutsLoaded = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<Cheque | null>(null);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly filtered = signal(false);
  protected readonly filters = inject(NonNullableFormBuilder).group({
    q: [''], from: [''], to: [''], status: ['' as Cheque['status'] | ''],
  });
  private readonly filterValues = toSignal(this.filters.valueChanges, { initialValue: this.filters.getRawValue() });

  protected readonly exportUrl = computed(() => {
    const f = this.filterValues();
    const params = new URLSearchParams();
    if (f.q?.trim()) params.set('q', f.q.trim());
    if (f.from && isValidIsoDate(f.from)) params.set('from', f.from);
    if (f.to && isValidIsoDate(f.to)) params.set('to', f.to);
    const imp = Number(this.importId());
    if (imp > 0) params.set('importId', String(imp));
    const qs = params.toString();
    return qs ? `/api/reports/printed-cheques.xlsx?${qs}` : '/api/reports/printed-cheques.xlsx';
  });

  protected readonly firstShown = computed(() => (this.page() - 1) * PAGE_SIZE + 1);
  protected readonly lastShown = computed(() => Math.min(this.page() * PAGE_SIZE, this.total()));
  protected readonly showDate = showDate;
  protected readonly figures = formatFigures;
  private readonly today = todayIso();

  constructor() {
    // Loads the list when the screen opens, and again when the address switches to another upload's cheques.
    effect(() => {
      this.importId();
      untracked(() => void this.goTo(1));
    });
  }

  ngOnInit(): void {
    this.layoutsApi.list()
      .then((list) => { this.layouts.set(list); this.layoutsLoaded.set(true); })
      .catch(() => undefined);
  }

  private async load(): Promise<void> {
    const f = this.filters.getRawValue();
    const importId = Number(this.importId()) || null;
    this.filtered.set(!!(f.q || f.from || f.to || f.status || importId));
    try {
      const result = await this.api.list({ ...f, importId, page: this.page() });
      this.cheques.set(result.items);
      this.total.set(result.total);
    } catch (err) {
      this.error.set(errorMessage(err, 'The register could not be loaded.'));
    }
  }

  protected goTo(page: number): Promise<void> {
    this.page.set(page);
    return this.load();
  }

  protected search(): void {
    void this.goTo(1);
  }

  protected clearFilters(): void {
    this.filters.reset();
    void this.goTo(1);
  }

  protected flag(c: Cheque): string {
    if (c.status === 'cancelled') return '';
    const p = postDated(c.date, this.today);
    if (p.label === 'Today') return 'Today';
    if (p.label === 'Post-dated') return `Post-dated · ${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'}`;
    return '';
  }

  protected effectiveStatus(c: Cheque): Cheque['status'] {
    if (c.status === 'cancelled') return 'cancelled';
    if (c.status === 'printed' || c.printedAt !== null) return 'printed';
    return 'not_printed';
  }

  protected statusText(c: Cheque): string {
    return STATUS[this.effectiveStatus(c)];
  }

  protected newCheque(): void {
    this.editing.set(null);
    this.formOpen.set(true);
    this.notice.set('');
  }

  protected edit(c: Cheque): void {
    this.editing.set(c);
    this.formOpen.set(true);
    this.notice.set('');
  }

  protected closeForm(): void {
    this.formOpen.set(false);
    this.editing.set(null);
  }

  protected onSaved(event: SavedCheque): void {
    if (!event.keepOpen) {
      this.closeForm();
      // The form is gone, so its warning is repeated here.
      this.notice.set(event.duplicateChequeNo
        ? `Cheque number ${event.cheque.chequeNo} is already in the register. Check that it is not entered twice.`
        : '');
    }
    void this.load();
  }

  protected async markPrinted(c: Cheque): Promise<void> {
    this.error.set('');
    try {
      const [updated] = await this.api.markPrinted([c.id]);
      if (updated) {
        this.cheques.update((list) => list.map((item) => (item.id === c.id ? updated : item)));
      }
      await this.load();
    } catch (err) {
      this.error.set(errorMessage(err, 'The cheque could not be marked as printed.'));
    }
  }

  protected async cancel(c: Cheque): Promise<void> {
    if (!confirm(`Cancel the cheque to ${c.partyName} for ₹${formatFigures(c.amountPaise)}? It stays in the register, marked as cancelled.`)) return;
    await this.act(() => this.api.cancel(c.id));
  }

  protected async remove(c: Cheque): Promise<void> {
    if (!confirm(`Delete the cheque to ${c.partyName} for ₹${formatFigures(c.amountPaise)}? This cannot be undone.`)) return;
    await this.act(() => this.api.remove(c.id));
  }

  private async act(work: () => Promise<unknown>): Promise<void> {
    this.error.set('');
    try {
      await work();
    } catch (err) {
      this.error.set(errorMessage(err));
    }
    await this.load();
  }
}
