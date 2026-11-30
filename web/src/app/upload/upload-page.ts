import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { ChequeInput, ImportPreview, ImportRow, ImportSummary, Layout } from '@chequeleaf/shared';
import { errorMessage } from '../core/errors';
import { LayoutsApi } from '../layouts/layouts-api';
import { errorText } from './import-errors';
import { ImportsApi } from './imports-api';

const MAX_BYTES = 5 * 1024 * 1024;

@Component({
  selector: 'cl-upload-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <div class="page-head"><h1>Upload a list</h1></div>
    <p class="muted">
      Upload an Excel (.xlsx) or CSV file with one cheque per row. The first row holds the headings; only Name and Amount
      are required. You see every row before anything is added.
      <a [href]="api.sampleUrl" download>Download a sample file</a>
    </p>
    @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }
    @if (note()) { <div class="notice notice-ok" role="status" style="margin-bottom: 12px">{{ note() }}</div> }

    @if (preview(); as p) {
      <div class="card stack" style="margin-bottom: 20px">
        <h2>{{ p.fileName }}</h2>
        <div class="table-wrap preview" data-test="preview">
          <table class="data">
            <thead><tr><th>Row</th><th>Name</th><th class="num">Amount</th><th>Date</th><th>Cheque no.</th><th>Result</th></tr></thead>
            <tbody>
              @for (row of p.rows; track row.rowNumber) {
                <tr [class.has-error]="row.errors.length > 0">
                  <td class="mono">{{ row.rowNumber }}</td>
                  <td>{{ row.raw.name }}</td>
                  <td class="num mono">{{ row.raw.amount }}</td>
                  <td>{{ row.raw.date || 'Today' }}</td>
                  <td class="mono">{{ row.raw.chequeNo }}</td>
                  <td>{{ result(row) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="row">
          <strong data-test="summary">{{ summary() }}</strong>
          <span class="grow"></span>
          <label class="field" style="width: 220px"><span>Cheque layout for these rows</span>
            <select data-test="layout" #layoutBox (change)="layoutId.set(layoutBox.value ? +layoutBox.value : null)">
              <option value="">Default layout</option>
              @for (l of layouts(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
            </select>
          </label>
          <button class="btn btn-primary" type="button" data-test="add" [disabled]="p.validCount === 0 || busy()" (click)="add()">
            Add to register
          </button>
          <button class="btn" type="button" (click)="reset()">Cancel</button>
        </div>
      </div>
    } @else {
      <label class="card drop">
        <strong>{{ busy() ? 'Reading the file…' : 'Choose a file' }}</strong>
        <span class="muted">.xlsx or .csv, up to 5 MB and 5,000 rows</span>
        <input type="file" accept=".xlsx,.csv" [disabled]="busy()" (change)="chosen($event)" />
      </label>
    }

    <h2 style="margin-top: 24px">Earlier uploads</h2>
    <div class="table-wrap">
      @if (uploads().length === 0) {
        <div class="empty">No lists have been uploaded yet.</div>
      } @else {
        <table class="data">
          <thead><tr><th>File</th><th>Uploaded</th><th class="num">Rows</th><th class="num">Not printed</th><th></th></tr></thead>
          <tbody>
            @for (u of uploads(); track u.id) {
              <tr>
                <td>{{ u.fileName }}</td>
                <td>{{ when(u.createdAt) }}</td>
                <td class="num mono">{{ u.rowCount }}</td>
                <td class="num mono">{{ u.unprintedCount }}</td>
                <td><div class="row row-end">
                  <a class="btn btn-small" [routerLink]="['/register']" [queryParams]="{ importId: u.id }">Show cheques</a>
                  @if (u.unprintedCount > 0) {
                    <button class="btn btn-small btn-danger" type="button" (click)="undo(u)">Remove unprinted cheques</button>
                  }
                </div></td>
              </tr>
            }
          </tbody>
        </table>
      }
    </div>
  `,
  styles: `
    .drop { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; border-style: dashed; cursor: pointer; }
    .drop input { margin-top: 6px; }
    .preview { max-height: 420px; }
    tr.has-error td { background: var(--danger-soft); color: var(--danger); }
  `,
})
export class UploadPage implements OnInit {
  protected readonly api = inject(ImportsApi);
  private readonly layoutsApi = inject(LayoutsApi);
  private readonly router = inject(Router);

  protected readonly preview = signal<ImportPreview | null>(null);
  protected readonly layouts = signal<Layout[]>([]);
  protected readonly uploads = signal<ImportSummary[]>([]);
  protected readonly layoutId = signal<number | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly note = signal('');

  protected readonly summary = computed(() => {
    const p = this.preview();
    if (!p) return '';
    const plural = p.validCount === 1 ? 'row' : 'rows';
    return `${p.validCount} ${plural} will be added, ${p.errorCount} will be skipped`;
  });

  ngOnInit(): void {
    this.layoutsApi.list().then((list) => this.layouts.set(list)).catch(() => undefined);
    void this.loadUploads();
  }

  private async loadUploads(): Promise<void> {
    try {
      this.uploads.set(await this.api.list());
    } catch (err) {
      this.error.set(errorMessage(err));
    }
  }

  protected result(row: ImportRow): string {
    return row.errors.length === 0 ? 'Will be added' : row.errors.map(errorText).join('. ');
  }

  protected when(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  protected async chosen(event: Event): Promise<void> {
    const picker = event.target as HTMLInputElement;
    const file = picker.files?.[0];
    if (!file) return;
    this.error.set('');
    this.note.set('');
    if (file.size > MAX_BYTES) {
      this.error.set('That file is larger than 5 MB. Split the list into smaller files.');
      picker.value = '';
      return;
    }
    this.busy.set(true);
    try {
      this.preview.set(await this.api.preview(file));
      this.layoutId.set(null);
    } catch (err) {
      this.error.set(errorMessage(err, 'The file could not be read.'));
    } finally {
      this.busy.set(false);
      try {
        picker.value = ''; // so the same file can be chosen again after it is corrected
      } catch {
        // some browsers do not allow clearing a file picker; the next choice replaces it anyway
      }
    }
  }

  protected reset(): void {
    this.preview.set(null);
    this.error.set('');
  }

  protected async add(): Promise<void> {
    const p = this.preview();
    if (!p || p.validCount === 0 || this.busy()) return;
    const rows = p.rows.map((r) => r.input).filter((r): r is ChequeInput => r !== null);
    this.busy.set(true);
    this.error.set('');
    try {
      const result = await this.api.confirm(p.fileName, this.layoutId(), rows);
      await this.router.navigate(['/register'], { queryParams: { importId: result.importId } });
    } catch (err) {
      this.error.set(errorMessage(err, 'The list could not be added.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async undo(upload: ImportSummary): Promise<void> {
    const n = upload.unprintedCount;
    if (!confirm(`Remove the ${n} unprinted cheque${n === 1 ? '' : 's'} that came from "${upload.fileName}"? Printed cheques stay.`)) return;
    this.error.set('');
    try {
      const { removed } = await this.api.removeUnprinted(upload.id);
      this.note.set(`${removed} cheque${removed === 1 ? '' : 's'} removed.`);
    } catch (err) {
      this.error.set(errorMessage(err));
    }
    await this.loadUploads();
  }
}
