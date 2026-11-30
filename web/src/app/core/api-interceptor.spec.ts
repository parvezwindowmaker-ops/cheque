import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { apiInterceptor } from './api-interceptor';
import { SessionStore } from './session-store';

@Component({ template: '' })
class Blank {}

describe('apiInterceptor', () => {
  let http: HttpClient;
  let server: HttpTestingController;
  let store: SessionStore;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([apiInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'login', component: Blank }, { path: 'register', component: Blank }]),
      ],
    });
    http = TestBed.inject(HttpClient);
    server = TestBed.inject(HttpTestingController);
    store = TestBed.inject(SessionStore);
    router = TestBed.inject(Router);
    store.setLoggedIn({ id: 1, businessName: 'Acme', username: 'owner' }, 'token-123');
    await router.navigateByUrl('/register');
  });

  afterEach(() => server.verify());

  it('adds the anti-forgery token to a POST', () => {
    http.post('/api/cheques', {}).subscribe();
    const req = server.expectOne('/api/cheques');
    expect(req.request.headers.get('X-CSRF-Token')).toBe('token-123');
    req.flush({});
  });

  it('does not add it to a GET', () => {
    http.get('/api/cheques').subscribe();
    const req = server.expectOne('/api/cheques');
    expect(req.request.headers.has('X-CSRF-Token')).toBe(false);
    req.flush({});
  });

  it('sends the user to the login screen when the session has ended', async () => {
    http.get('/api/cheques').subscribe({ error: () => undefined });
    server.expectOne('/api/cheques').flush({ error: { code: 'not_logged_in' } }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(store.account()).toBeNull();
    expect(router.url).toBe('/login');
  });

  it('stays put when the login itself is refused', async () => {
    http.post('/api/auth/login', {}).subscribe({ error: () => undefined });
    server.expectOne('/api/auth/login').flush({ error: { code: 'bad_login' } }, { status: 401, statusText: 'Unauthorized' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(router.url).toBe('/register');
    expect(store.account()).not.toBeNull();
  });
});
