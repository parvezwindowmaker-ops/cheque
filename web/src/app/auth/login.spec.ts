import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionStore } from '../core/session-store';
import { Login } from './login';

describe('Login', () => {
  async function open(canRegister: boolean): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    TestBed.inject(SessionStore).canRegister.set(canRegister);
    const fixture = TestBed.createComponent(Login);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('offers to create another account on the computer ChequeLeaf runs on', async () => {
    expect((await open(true)).textContent).toContain('Create another account');
  });

  it('does not offer it on another computer of the office network', async () => {
    expect((await open(false)).textContent).not.toContain('Create another account');
  });
});
