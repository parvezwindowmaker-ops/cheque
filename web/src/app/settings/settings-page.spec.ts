import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { defaultSettings } from '@chequeleaf/shared';
import { SessionStore } from '../core/session-store';
import { SettingsPage } from './settings-page';

describe('SettingsPage', () => {
  let fixture: ComponentFixture<SettingsPage>;
  let server: HttpTestingController;
  const el = () => fixture.nativeElement as HTMLElement;
  const find = <T extends HTMLElement = HTMLInputElement>(name: string) => el().querySelector<T>(`[data-test="${name}"]`)!;
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const type = async (name: string, value: string) => {
    const box = find(name);
    box.value = value;
    box.dispatchEvent(new Event(box.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await settle();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    server = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    server.expectOne('/api/settings').flush(defaultSettings('Acme Traders'));
    await settle();
  });

  it('shows how a cheque will read with the saved marks', () => {
    expect(find<HTMLElement>('example-payee').textContent?.trim()).toBe('**HP Power Pvt Ltd.**');
    expect(find<HTMLElement>('example-figures').textContent?.trim()).toBe('**10,54,908/-');
    expect(find<HTMLElement>('example-words').textContent?.trim()).toBe('**Ten Lakh Fifty Four Thousand Nine Hundred Eight Only/-');
  });

  it('updates the example as the marks are changed', async () => {
    await type('payee-start', '#');
    expect(find<HTMLElement>('example-payee').textContent?.trim()).toBe('#HP Power Pvt Ltd.**');
    await type('text-case', 'upper');
    expect(find<HTMLElement>('example-payee').textContent?.trim()).toBe('#HP POWER PVT LTD.**');
  });

  it('saves the edited values and renames the business in the app', async () => {
    await type('business-name', 'New Name');
    await type('payee-start', '#');
    find<HTMLButtonElement>('save').click();
    await settle();
    const req = server.expectOne({ method: 'PUT', url: '/api/settings' });
    expect(req.request.body).toEqual({ ...defaultSettings('New Name'), payeeStart: '#' });
    TestBed.inject(SessionStore).setLoggedIn({ id: 1, businessName: 'Acme Traders', username: 'owner' }, 't');
    req.flush(req.request.body);
    await settle();
    expect(TestBed.inject(SessionStore).account()?.businessName).toBe('New Name');
    expect(el().textContent).toContain('Settings saved');
  });
});
