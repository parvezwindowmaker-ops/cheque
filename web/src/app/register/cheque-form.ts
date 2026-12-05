import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, NonNullableFormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import {
  amountToWords, formatFigures, parseAmountToPaise,
  type AccountType, type Cheque, type ChequeInput, type Layout, type Party,
} from '@chequeleaf/shared';
import { errorMessage } from '../core/errors';
import { ChequesApi } from './cheques-api';
import { todayIso } from './today';

export interface SavedCheque {
  cheque: Cheque;
  duplicateChequeNo: boolean;
  /** True after "Save and add another": the form stays open for the next cheque. */
  keepOpen: boolean;
}

const tidy = (s: string) => s.trim().replace(/\s+/g, ' ');
const amountValidator = (control: AbstractControl<string>): ValidationErrors | null =>
  parseAmountToPaise(control.value) === null ? { amount: true } : null;
const notBlank = (control: AbstractControl<string>): ValidationErrors | null =>
  control.value.trim() === '' ? { required: true } : null;

@Component({
  selector: 'cl-cheque-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <form class="card stack" [formGroup]="form" (ngSubmit)="save(false)">
      <h2>{{ cheque() ? 'Edit cheque' : 'New cheque' }}</h2>
      @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
      @if (notice()) { <div class="notice notice-warn" role="status" data-test="notice">{{ notice() }}</div> }

      <div class="form-grid">
        <label class="field"><span>Cheque date</span>
          <input type="date" formControlName="date" data-test="date" />
        </label>
        <label class="field"><span>Cheque number</span>
          <input type="text" formControlName="chequeNo" data-test="cheque-no" inputmode="numeric" maxlength="6" class="mono" placeholder="Six digits, optional" />
          @if (form.controls.chequeNo.invalid && form.controls.chequeNo.touched) {
            <span class="problem">Enter all six digits, or leave it empty.</span>
          }
        </label>
        <label class="field wide"><span>Name of party</span>
          <input type="text" formControlName="partyName" data-test="party" list="cl-parties" maxlength="120" autocomplete="off"
            (input)="suggest()" (change)="partyChosen()" />
          <datalist id="cl-parties">
            @for (p of parties(); track p.id) { <option [value]="p.name"></option> }
          </datalist>
        </label>
        <label class="field"><span>Amount, ₹</span>
          <input type="text" formControlName="amount" data-test="amount" inputmode="decimal" class="mono" autocomplete="off" />
          @if (paise(); as p) {
            <span class="hint" data-test="amount-words">₹ {{ figures(p) }} · {{ words(p) }}</span>
          } @else if (form.controls.amount.touched) {
            <span class="problem" data-test="amount-problem">Enter an amount from ₹1 to ₹9,99,99,99,999.99</span>
          }
        </label>
        <label class="field"><span>Cheque type</span>
          <select formControlName="crossing" data-test="crossing">
            <option value="ac_payee">A/c Payee</option>
            <option value="none">No crossing</option>
          </select>
        </label>
        <label class="field"><span>Purpose of payment</span>
          <input type="text" formControlName="purpose" data-test="purpose" list="cl-purposes" maxlength="120" autocomplete="off" />
          <datalist id="cl-purposes">
            @for (p of purposes(); track p) { <option [value]="p"></option> }
          </datalist>
        </label>
        <label class="field"><span>Cheque layout</span>
          <select formControlName="layoutId">
            <option value="">Default layout</option>
            @for (l of layouts(); track l.id) { <option [value]="l.id">{{ l.name }}</option> }
          </select>
        </label>

        <label class="check wide">
          <input type="checkbox" formControlName="isRtgs" data-test="rtgs" />
          RTGS/NEFT cheque: made out to the bank, with the beneficiary's details printed on the back
        </label>

        @if (isRtgs()) {
          <label class="field"><span>Beneficiary name</span><input type="text" formControlName="benName" maxlength="120" /></label>
          <label class="field"><span>Beneficiary A/c number</span>
            <input type="text" formControlName="benAccountNo" data-test="ben-account" maxlength="40" class="mono" />
          </label>
          <label class="field"><span>A/c type</span>
            <select formControlName="benAccountType">
              <option value="">Not stated</option>
              @for (t of accountTypes; track t) { <option [value]="t">{{ t }}</option> }
            </select>
          </label>
          <label class="field"><span>Bank name</span><input type="text" formControlName="benBank" maxlength="120" /></label>
          <label class="field"><span>IFSC</span>
            <input type="text" formControlName="benIfsc" data-test="ben-ifsc" maxlength="20" class="mono" />
          </label>
          <label class="field"><span>Mobile</span><input type="text" formControlName="benMobile" maxlength="20" class="mono" /></label>
          <label class="field"><span>Bill number</span>
            <input type="text" formControlName="billNo" data-test="bill-no" maxlength="120" />
          </label>
        }
      </div>

      <div class="row">
        <button class="btn btn-primary" type="submit" data-test="save" [disabled]="form.invalid || busy()">Save</button>
        @if (!cheque()) {
          <button class="btn" type="button" data-test="save-more" [disabled]="form.invalid || busy()" (click)="save(true)">Save and add another</button>
        }
        <button class="btn btn-quiet" type="button" (click)="closed.emit()">Close</button>
      </div>
    </form>
  `,
})
export class ChequeForm implements OnInit {
  /** The cheque being edited, or null for a new one. */
  readonly cheque = input<Cheque | null>(null);
  readonly layouts = input<Layout[]>([]);
  readonly saved = output<SavedCheque>();
  readonly closed = output<void>();

  private readonly api = inject(ChequesApi);

  protected readonly accountTypes: AccountType[] = ['Saving', 'Current', 'OD', 'CC', 'Loan'];
  protected readonly parties = signal<Party[]>([]);
  protected readonly purposes = signal<string[]>([]);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly busy = signal(false);

  protected readonly form = inject(NonNullableFormBuilder).group({
    date: [todayIso(), Validators.required],
    partyName: ['', [notBlank, Validators.maxLength(120)]],
    amount: ['', amountValidator],
    chequeNo: ['', Validators.pattern(/^(\d{6})?$/)],
    crossing: ['ac_payee' as Cheque['crossing']],
    purpose: [''],
    layoutId: [''],
    isRtgs: [false],
    billNo: [''],
    benName: [''],
    benAccountNo: [''],
    benAccountType: ['' as AccountType],
    benBank: [''],
    benIfsc: [''],
    benMobile: [''],
  });

  private readonly amountText = toSignal(this.form.controls.amount.valueChanges, { initialValue: '' });
  protected readonly isRtgs = toSignal(this.form.controls.isRtgs.valueChanges, { initialValue: false });
  protected readonly paise = computed(() => parseAmountToPaise(this.amountText()));
  protected readonly figures = formatFigures;
  protected readonly words = amountToWords;

  constructor() {
    // Opening another cheque for editing refills the form; switching to a new cheque empties it.
    effect(() => {
      const c = this.cheque();
      untracked(() => (c ? this.fill(c) : this.clear()));
    });
  }

  ngOnInit(): void {
    this.api.purposes().then((list) => this.purposes.set(list)).catch(() => undefined);
  }

  private fill(c: Cheque): void {
    this.form.reset({
      date: c.date,
      partyName: c.partyName,
      amount: formatFigures(c.amountPaise),
      chequeNo: c.chequeNo,
      crossing: c.crossing,
      purpose: c.purpose,
      layoutId: c.layoutId === null ? '' : String(c.layoutId),
      isRtgs: c.isRtgs,
      billNo: c.billNo,
      benName: c.beneficiary.name,
      benAccountNo: c.beneficiary.accountNo,
      benAccountType: c.beneficiary.accountType,
      benBank: c.beneficiary.bankName,
      benIfsc: c.beneficiary.ifsc,
      benMobile: c.beneficiary.mobile,
    });
    this.notice.set('');
    this.error.set('');
  }

  /** A new cheque starts empty on today's date, like a freshly opened form. */
  private clear(): void {
    this.form.reset({ date: todayIso() });
    this.parties.set([]);
    this.notice.set('');
    this.error.set('');
  }

  /** Looks up parties whose name contains what has been typed. */
  protected async suggest(): Promise<void> {
    const typed = this.form.controls.partyName.value.trim();
    if (typed === '') return;
    try {
      this.parties.set(await this.api.parties(typed));
    } catch {
      // Suggestions are a convenience; typing continues without them.
    }
  }

  /** A known party brings its saved beneficiary details with it. */
  protected async partyChosen(): Promise<void> {
    const name = tidy(this.form.controls.partyName.value).toLowerCase();
    if (name === '') return;
    let list = this.parties();
    try {
      list = await this.api.parties(name);
      this.parties.set(list);
    } catch {
      // fall back to the suggestions already loaded
    }
    const party = list.find((p) => p.name.toLowerCase() === name);
    const b = party?.beneficiary;
    if (!b || Object.values(b).every((v) => v === '')) return;
    this.form.patchValue({
      benName: b.name, benAccountNo: b.accountNo, benAccountType: b.accountType,
      benBank: b.bankName, benIfsc: b.ifsc, benMobile: b.mobile,
    });
  }

  private toInput(): ChequeInput | null {
    const v = this.form.getRawValue();
    const amountPaise = parseAmountToPaise(v.amount);
    if (amountPaise === null) return null;
    return {
      date: v.date,
      partyName: tidy(v.partyName),
      amountPaise,
      chequeNo: v.chequeNo,
      crossing: v.crossing,
      purpose: tidy(v.purpose),
      isRtgs: v.isRtgs,
      billNo: v.isRtgs ? tidy(v.billNo) : '',
      beneficiary: {
        name: tidy(v.benName), accountNo: tidy(v.benAccountNo), accountType: v.benAccountType,
        bankName: tidy(v.benBank), ifsc: tidy(v.benIfsc), mobile: tidy(v.benMobile),
      },
      layoutId: v.layoutId === '' ? null : Number(v.layoutId),
    };
  }

  protected async save(keepOpen: boolean): Promise<void> {
    const body = this.toInput();
    if (!body || this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      const editing = this.cheque();
      const result = editing ? await this.api.update(editing.id, body) : await this.api.create(body);
      if (result.duplicateChequeNo) {
        this.notice.set(`Cheque number ${result.cheque.chequeNo} is already in the register. Check that it is not entered twice.`);
      }
      if (keepOpen) {
        // The next cheque usually has the same date; everything else starts empty.
        this.form.reset({ date: body.date, crossing: body.crossing, layoutId: this.form.controls.layoutId.value });
        this.parties.set([]);
        if (body.purpose && !this.purposes().includes(body.purpose)) this.purposes.update((list) => [body.purpose, ...list]);
      }
      this.saved.emit({ ...result, keepOpen });
    } catch (err) {
      this.error.set(errorMessage(err, 'The cheque could not be saved.'));
    } finally {
      this.busy.set(false);
    }
  }
}
