import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { authGuard } from './auth-guard';

describe('authGuard', () => {
  let server: HttpTestingController;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  });

  async function run(state: object) {
    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Promise<boolean | UrlTree>;
    server.expectOne('/api/auth/state').flush(state);
    return result;
  }
  const urlOf = (result: boolean | UrlTree) => (result instanceof UrlTree ? router.serializeUrl(result) : result);

  it('sends a fresh install to the setup screen', async () => {
    expect(urlOf(await run({ hasAccounts: false, account: null, csrfToken: null }))).toBe('/setup');
  });

  it('sends a logged-out visitor to the login screen', async () => {
    expect(urlOf(await run({ hasAccounts: true, account: null, csrfToken: null }))).toBe('/login');
  });

  it('lets a logged-in user through', async () => {
    const state = { hasAccounts: true, account: { id: 1, businessName: 'Acme', username: 'owner' }, csrfToken: 'abc' };
    expect(await run(state)).toBe(true);
  });
});
