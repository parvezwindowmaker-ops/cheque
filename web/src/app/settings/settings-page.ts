import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { amountToWords, defaultSettings, formatFigures, type Settings } from '@chequeleaf/shared';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { SessionStore } from '../core/session-store';

const SAMPLE_PAISE = 105490800;
const SAMPLE_PARTY = 'HP Power Pvt Ltd.';

@Component({
  selector: 'cl-settings-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="page-head"><h1>Settings</h1></div>
    @if (error()) { <div class="notice notice-error" role="alert" style="margin-bottom: 12px">{{ error() }}</div> }
    @if (saved()) { <div class="notice notice-ok" role="status" style="margin-bottom: 12px">Settings saved.</div> }

    <form class="card stack" style="max-width: 720px" [formGroup]="form" (ngSubmit)="save()">
      <label class="field"><span>Business name</span>
        <input type="text" formControlName="businessName" data-test="business-name" maxlength="80" />
      </label>

      <div>
        <h2>Marks printed around the details</h2>
        <p class="muted">Marks such as ** before and /- after stop anyone adding to what is written. Each can be up to 5 characters, or empty.</p>
        <div class="marks">
          <span></span><span class="head">Before</span><span class="head">After</span>
          <span>Payee name</span>
          <input type="text" formControlName="payeeStart" data-test="payee-start" maxlength="5" class="mono" aria-label="Before the payee name" />
          <input type="text" formControlName="payeeEnd" maxlength="5" class="mono" aria-label="After the payee name" />
          <span>Amount in figures</span>
          <input type="text" formControlName="figuresStart" maxlength="5" class="mono" aria-label="Before the amount in figures" />
          <input type="text" formControlName="figuresEnd" maxlength="5" class="mono" aria-label="After the amount in figures" />
          <span>Amount in words</span>
          <input type="text" formControlName="wordsStart" maxlength="5" class="mono" aria-label="Before the amount in words" />
          <input type="text" formControlName="wordsEnd" maxlength="5" class="mono" aria-label="After the amount in words" />
        </div>
      </div>

      <div class="form-grid">
        <label class="field"><span>Text style for payee and amount in words</span>
          <select formControlName="textCase" data-test="text-case">
            <option value="normal">Normal text</option>
            <option value="upper">CAPITAL TEXT</option>
          </select>
        </label>
        <label class="field"><span>Payee text on an RTGS/NEFT cheque</span>
          <input type="text" formControlName="selfText" maxlength="60" />
          <span class="hint">Printed instead of the party name, for example "Yourself" or your bank's name.</span>
        </label>
      </div>

      <div class="example">
        <h2>How a cheque will read</h2>
        <dl>
          <dt>Payee</dt><dd class="mono" data-test="example-payee">{{ example().payee }}</dd>
          <dt>Words</dt><dd class="mono" data-test="example-words">{{ example().words }}</dd>
          <dt>Figures</dt><dd class="mono" data-test="example-figures">{{ example().figures }}</dd>
        </dl>
      </div>

      <div class="row">
        <button class="btn btn-primary" type="submit" data-test="save" [disabled]="form.invalid || busy() || !loaded()">Save settings</button>
        <span class="grow"></span>
        <a routerLink="/change-password">Change password</a>
      </div>
    </form>
  `,
  styles: `
    .marks { display: grid; grid-template-columns: 180px 90px 90px; gap: 8px 12px; align-items: center; }
    .marks .head { font-size: 12px; font-weight: 600; color: var(--ink-soft); }
    .example { background: var(--paper); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 14px; }
    dl { display: grid; grid-template-columns: 70px minmax(0, 1fr); gap: 6px 12px; margin: 0; }
    dt { color: var(--ink-soft); font-size: 12px; font-weight: 600; }
    dd { margin: 0; overflow-wrap: anywhere; }
  `,
})
export class SettingsPage implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly store = inject(SessionStore);

  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(NonNullableFormBuilder).group({
    businessName: ['', [Validators.required, Validators.maxLength(80)]],
    payeeStart: ['', Validators.maxLength(5)],
    payeeEnd: ['', Validators.maxLength(5)],
    figuresStart: ['', Validators.maxLength(5)],
    figuresEnd: ['', Validators.maxLength(5)],
    wordsStart: ['', Validators.maxLength(5)],
    wordsEnd: ['', Validators.maxLength(5)],
    textCase: ['normal' as Settings['textCase']],
    selfText: ['', [Validators.required, Validators.maxLength(60)]],
  });

  private readonly values = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });
  /** The same wording the print screen produces, for a made-up cheque. */
  protected readonly example = computed(() => {
    const v = { ...defaultSettings(''), ...this.values() };
    const cased = (s: string) => (v.textCase === 'upper' ? s.toUpperCase() : s);
    return {
      payee: cased(v.payeeStart + SAMPLE_PARTY + v.payeeEnd),
      words: cased(v.wordsStart + amountToWords(SAMPLE_PAISE) + v.wordsEnd),
      figures: v.figuresStart + formatFigures(SAMPLE_PAISE) + v.figuresEnd,
    };
  });

  ngOnInit(): void {
    firstValueFrom(this.http.get<Settings>('/api/settings'))
      .then((s) => {
        this.form.reset(s);
        this.loaded.set(true);
      })
      .catch((err) => this.error.set(errorMessage(err, 'The settings could not be loaded.')));
  }

  protected async save(): Promise<void> {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.saved.set(false);
    try {
      const v = this.form.getRawValue();
      const body: Settings = { ...v, businessName: v.businessName.trim(), selfText: v.selfText.trim() };
      const result = await firstValueFrom(this.http.put<Settings>('/api/settings', body));
      this.form.reset(result);
      this.store.rename(result.businessName);
      this.saved.set(true);
    } catch (err) {
      this.error.set(errorMessage(err, 'The settings could not be saved.'));
    } finally {
      this.busy.set(false);
    }
  }
}
