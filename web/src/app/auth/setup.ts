import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { Account, SessionStore } from '../core/session-store';

@Component({
  selector: 'cl-setup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="entry">
      <form class="card stack" [formGroup]="form" (ngSubmit)="submit()">
        <div class="brand">ChequeLeaf <small>Create your account</small></div>
        @if (!store.canRegister()) {
          <div class="notice" role="status">
            New accounts can be created only on the computer ChequeLeaf runs on. Open it there through localhost.
          </div>
        }
        @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
        <label class="field"><span>Business name</span>
          <input type="text" formControlName="businessName" autocomplete="organization" />
        </label>
        <label class="field"><span>Username</span>
          <input type="text" formControlName="username" autocomplete="username" />
          <span class="hint">Letters, digits, dot, dash or underscore. At least 3.</span>
        </label>
        <label class="field"><span>Password</span>
          <input type="password" formControlName="password" autocomplete="new-password" />
          <span class="hint">At least 8 characters.</span>
        </label>
        <button class="btn btn-primary" type="submit" [disabled]="form.invalid || busy() || !store.canRegister()">Create account</button>
        @if (store.hasAccounts()) { <a routerLink="/login">Back to log in</a> }
      </form>
    </div>
  `,
})
export class Setup {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly store = inject(SessionStore);

  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly form = inject(NonNullableFormBuilder).group({
    businessName: ['', [Validators.required, Validators.maxLength(80)]],
    username: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(40), Validators.pattern(/^[A-Za-z0-9._-]+$/)]],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  protected async submit(): Promise<void> {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const res = await firstValueFrom(
        this.http.post<{ account: Account; csrfToken: string }>('/api/auth/register', this.form.getRawValue()),
      );
      this.store.setLoggedIn(res.account, res.csrfToken);
      await this.router.navigateByUrl('/');
    } catch (err) {
      this.error.set(errorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}
