import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';

@Component({
  selector: 'cl-change-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule],
  template: `
    <div class="page-head"><h1>Change password</h1></div>
    <form class="card stack" style="max-width: 420px" [formGroup]="form" (ngSubmit)="submit()">
      @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
      @if (done()) { <div class="notice notice-ok" role="status">Your password has been changed.</div> }
      <label class="field"><span>Current password</span>
        <input type="password" formControlName="oldPassword" autocomplete="current-password" />
      </label>
      <label class="field"><span>New password</span>
        <input type="password" formControlName="newPassword" autocomplete="new-password" />
        <span class="hint">At least 8 characters.</span>
      </label>
      <div><button class="btn btn-primary" type="submit" [disabled]="form.invalid || busy()">Change password</button></div>
    </form>
  `,
})
export class ChangePassword {
  private readonly http = inject(HttpClient);

  protected readonly error = signal('');
  protected readonly done = signal(false);
  protected readonly busy = signal(false);
  protected readonly form = inject(NonNullableFormBuilder).group({
    oldPassword: ['', Validators.required],
    newPassword: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected async submit(): Promise<void> {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.done.set(false);
    try {
      await firstValueFrom(this.http.post('/api/auth/password', this.form.getRawValue()));
      this.done.set(true);
      this.form.reset();
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
