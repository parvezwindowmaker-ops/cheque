import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface Account {
  id: number;
  businessName: string;
  username: string;
}

interface AuthState {
  hasAccounts: boolean;
  account: Account | null;
  csrfToken: string | null;
}

/** Who is logged in, and the token that every change sent to the server must carry. */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly http = inject(HttpClient);

  readonly account = signal<Account | null>(null);
  readonly csrfToken = signal<string | null>(null);
  readonly hasAccounts = signal(false);
  readonly loaded = signal(false);

  async load(): Promise<void> {
    const state = await firstValueFrom(this.http.get<AuthState>('/api/auth/state'));
    this.hasAccounts.set(state.hasAccounts);
    this.account.set(state.account);
    this.csrfToken.set(state.csrfToken);
    this.loaded.set(true);
  }

  setLoggedIn(account: Account, csrfToken: string): void {
    this.account.set(account);
    this.csrfToken.set(csrfToken);
    this.hasAccounts.set(true);
    this.loaded.set(true);
  }

  rename(businessName: string): void {
    this.account.update((a) => (a ? { ...a, businessName } : a));
  }

  clear(): void {
    this.account.set(null);
    this.csrfToken.set(null);
  }
}
