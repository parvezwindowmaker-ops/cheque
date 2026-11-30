import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SessionStore } from '../core/session-store';

@Component({
  selector: 'cl-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <nav class="side no-print" aria-label="Main">
      <div class="brand">ChequeLeaf <small>{{ store.account()?.businessName }}</small></div>
      <ul>
        @for (link of links; track link.path) {
          <li><a [routerLink]="link.path" routerLinkActive="active">{{ link.label }}</a></li>
        }
      </ul>
      <div class="foot">
        <span class="muted">{{ store.account()?.username }}</span>
        <button class="btn btn-small" type="button" (click)="logout()">Log out</button>
      </div>
    </nav>
    <main><router-outlet /></main>
  `,
  styles: `
    :host { display: grid; grid-template-columns: 208px minmax(0, 1fr); min-height: 100vh; }
    .side { background: var(--surface); border-right: 1px solid var(--line); padding: 18px 12px; display: flex; flex-direction: column; gap: 18px; position: sticky; top: 0; height: 100vh; }
    .brand { padding: 0 8px; }
    ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; flex: 1; }
    a { display: block; padding: 8px 10px; border-radius: var(--radius); color: var(--ink); text-decoration: none; font-weight: 500; }
    a:hover { background: var(--line-soft); }
    a.active { background: var(--accent-soft); color: var(--accent); }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 0 8px; }
    .foot .muted { overflow: hidden; text-overflow: ellipsis; }
    main { padding: 24px 28px 48px; min-width: 0; }
    @media print { :host { display: block; } main { padding: 0; } }
  `,
})
export class Shell {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  protected readonly store = inject(SessionStore);

  protected readonly links = [
    { path: '/register', label: 'Register' },
    { path: '/print', label: 'Print cheques' },
    { path: '/upload', label: 'Upload a list' },
    { path: '/layouts', label: 'Cheque layouts' },
    { path: '/reports', label: 'Reports' },
    { path: '/settings', label: 'Settings' },
  ];

  protected async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.store.clear();
      await this.router.navigateByUrl('/login');
    }
  }
}
