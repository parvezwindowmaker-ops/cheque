import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { errorMessage } from '../core/errors';
import { Account, SessionStore } from '../core/session-store';

@Component({
  selector: 'cl-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, RouterLink],
  template: `
    <div class="entry">
      <form class="card stack" [formGroup]="form" (ngSubmit)="submit()">
        <div class="brand">ChequeLeaf <small>Log in</small></div>
        @if (error()) { <div class="notice notice-error" role="alert">{{ error() }}</div> }
        <label class="field"><span>Username</span>
          <input type="text" formControlName="username" autocomplete="username" />
        </label>
        <label class="field"><span>Password</span>
          <input type="password" formControlName="password" autocomplete="current-password" />
        </label>
        <button class="btn btn-primary" type="submit" [disabled]="form.invalid || busy()">Log in</button>
        @if (store.canRegister()) { <a routerLink="/setup">Create another account</a> }
      </form>
    </div>
  `,
})
export class Login {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly store = inject(SessionStore);

  protected readonly error = signal('');
  protected readonly busy = signal(false);
  protected readonly form = inject(NonNullableFormBuilder).group({
    username: ['', Validators.required],
    password: ['', Validators.required],
  });

  protected async submit(): Promise<void> {
    if (this.form.invalid || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const res = await firstValueFrom(
        this.http.post<{ account: Account; csrfToken: string }>('/api/auth/login', this.form.getRawValue()),
      );
      this.store.setLoggedIn(res.account, res.csrfToken);
      await this.router.navigateByUrl('/');
    } catch (err) {
      // The server's message already says how long to wait after too many wrong attempts.
      this.error.set(errorMessage(err));
      this.form.controls.password.reset();
    } finally {
      this.busy.set(false);
    }
  }
}
