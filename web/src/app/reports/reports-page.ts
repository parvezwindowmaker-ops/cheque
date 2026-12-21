import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { formatFigures, isValidIsoDate } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';

interface PartyReport {
  rows: { partyName: string; totalPaise: number; count: number }[];
  totalPaise: number;
  count: number;
}
interface MonthReport {
  months: { month: string; totalPaise: number }[];
  totalPaise: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

@Component({
  selector: 'cl-reports-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-head">
      <h1>Reports</h1>
      <a class="btn no-print" data-test="export-excel" [href]="exportUrl()" download title="Download an Excel workbook of all parties with printed cheques">Export Excel</a>
      <button class="btn no-print" type="button" (click)="print()">Print this report</button>
    </div>
    <div class="tabs no-print" role="tablist">
      <button type="button" role="tab" data-test="tab-party" [class.on]="tab() === 'party'" [attr.aria-selected]="tab() === 'party'" (click)="show('party')">By party</button>
      <button type="button" role="tab" data-test="tab-month" [class.on]="tab() === 'month'" [attr.aria-selected]="tab() === 'month'" (click)="show('month')">By month</button>
    </div>
    @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }
    <p class="muted">Cancelled cheques are left out of both reports.</p>

    @if (tab() === 'party') {
      <form class="row filters no-print" (submit)="$event.preventDefault(); loadParty()">
        <label class="field"><span>From</span><input type="date" #from [value]="range().from" (change)="range.set({ from: from.value, to: range().to })" /></label>
        <label class="field"><span>To</span><input type="date" #to [value]="range().to" (change)="range.set({ from: range().from, to: to.value })" /></label>
        <button class="btn" type="submit">Show</button>
      </form>
      <div class="table-wrap">
        @if (party(); as r) {
          @if (r.rows.length === 0) {
            <div class="empty">No cheques in this period.</div>
          } @else {
            <table class="data">
              <thead><tr><th>Party</th><th class="num">Total amount, ₹</th><th class="num">Cheques</th></tr></thead>
              <tbody>
                @for (row of r.rows; track row.partyName) {
                  <tr><td>{{ row.partyName }}</td><td class="num mono">{{ figures(row.totalPaise) }}</td><td class="num mono">{{ row.count }}</td></tr>
                }
              </tbody>
              <tfoot><tr><td>Total</td><td class="num mono">{{ figures(r.totalPaise) }}</td><td class="num mono">{{ r.count }}</td></tr></tfoot>
            </table>
          }
        }
      </div>
    } @else {
      <form class="row filters no-print" (submit)="$event.preventDefault(); loadMonth()">
        <label class="field"><span>Starting month</span>
          <select #m (change)="start.set({ month: +m.value, year: start().year })">
            @for (name of monthNames; track name; let n = $index) { <option [value]="n + 1" [selected]="n + 1 === start().month">{{ name }}</option> }
          </select>
        </label>
        <label class="field" style="width: 110px"><span>Year</span>
          <input type="number" min="2000" max="2100" #y [value]="start().year" (change)="start.set({ month: start().month, year: y.valueAsNumber || start().year })" />
        </label>
        <button class="btn" type="submit">Show</button>
      </form>
      <div class="table-wrap">
        @if (month(); as r) {
          <table class="data">
            <thead><tr><th>Month</th><th class="num">Total amount, ₹</th></tr></thead>
            <tbody>
              @for (row of r.months; track row.month) {
                <tr><td>{{ monthLabel(row.month) }}</td><td class="num mono">{{ row.totalPaise ? figures(row.totalPaise) : '–' }}</td></tr>
              }
            </tbody>
            <tfoot><tr><td>Total</td><td class="num mono">{{ r.totalPaise ? figures(r.totalPaise) : '–' }}</td></tr></tfoot>
          </table>
        }
      </div>
    }
  `,
  styles: `
    .tabs { display: inline-flex; border: 1px solid var(--line); border-radius: var(--radius); overflow: hidden; margin-bottom: 12px; }
    .tabs button { font: inherit; font-weight: 500; border: 0; background: var(--surface); padding: 7px 16px; cursor: pointer; color: var(--ink); }
    .tabs button.on { background: var(--accent); color: var(--accent-ink); }
    .filters { align-items: flex-end; margin-bottom: 12px; }
    .table-wrap { max-width: 720px; }
  `,
})
export class ReportsPage implements OnInit {
  private readonly http = inject(HttpClient);

  protected readonly monthNames = MONTHS;
  protected readonly figures = formatFigures;
  protected readonly tab = signal<'party' | 'month'>('party');
  protected readonly party = signal<PartyReport | null>(null);
  protected readonly month = signal<MonthReport | null>(null);
  protected readonly range = signal({ from: '', to: '' });
  protected readonly start = signal({ month: new Date().getMonth() + 1, year: new Date().getFullYear() });
  protected readonly error = signal('');
  protected readonly exportUrl = computed(() => {
    const params = new URLSearchParams();
    if (this.tab() === 'party') {
      const { from, to } = this.range();
      if (from && isValidIsoDate(from)) params.set('from', from);
      if (to && isValidIsoDate(to)) params.set('to', to);
    }
    const qs = params.toString();
    return qs ? `/api/reports/printed-cheques.xlsx?${qs}` : '/api/reports/printed-cheques.xlsx';
  });

  ngOnInit(): void {
    void this.loadParty();
  }

  protected show(tab: 'party' | 'month'): void {
    this.tab.set(tab);
    void (tab === 'party' ? this.loadParty() : this.loadMonth());
  }

  protected async loadParty(): Promise<void> {
    let params = new HttpParams();
    const { from, to } = this.range();
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    await this.load(async () => this.party.set(await firstValueFrom(this.http.get<PartyReport>('/api/reports/by-party', { params }))));
  }

  protected async loadMonth(): Promise<void> {
    const { month, year } = this.start();
    const params = new HttpParams().set('month', month).set('year', year);
    await this.load(async () => this.month.set(await firstValueFrom(this.http.get<MonthReport>('/api/reports/by-month', { params }))));
  }

  private async load(work: () => Promise<void>): Promise<void> {
    this.error.set('');
    try {
      await work();
    } catch (err) {
      this.error.set(errorMessage(err, 'The report could not be loaded.'));
    }
  }

  /** 2026-01 → Jan 2026 */
  protected monthLabel(month: string): string {
    const [y, m] = month.split('-');
    return `${MONTHS[Number(m) - 1] ?? m} ${y}`;
  }

  protected print(): void {
    window.print();
  }
}
