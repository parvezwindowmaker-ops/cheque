import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionStore } from './session-store';

describe('SessionStore', () => {
  let store: SessionStore;
  let server: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(SessionStore);
    server = TestBed.inject(HttpTestingController);
  });

  it('loads who is logged in from the server', async () => {
    const loading = store.load();
    server.expectOne('/api/auth/state').flush({
      hasAccounts: true, account: { id: 1, businessName: 'Acme', username: 'owner' }, csrfToken: 'abc',
    });
    await loading;
    expect(store.hasAccounts()).toBe(true);
    expect(store.account()?.username).toBe('owner');
    expect(store.csrfToken()).toBe('abc');
    expect(store.loaded()).toBe(true);
  });

  it('forgets the account when cleared', () => {
    store.setLoggedIn({ id: 1, businessName: 'Acme', username: 'owner' }, 'abc');
    store.clear();
    expect(store.account()).toBeNull();
    expect(store.csrfToken()).toBeNull();
  });
});
