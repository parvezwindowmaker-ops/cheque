import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SessionStore } from '../core/session-store';
import { Setup } from './setup';

describe('Setup', () => {
  async function open(canRegister: boolean): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    TestBed.inject(SessionStore).canRegister.set(canRegister);
    const fixture = TestBed.createComponent(Setup);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('lets the server computer create an account', async () => {
    const page = await open(true);
    expect(page.textContent).not.toContain('only on the computer ChequeLeaf runs on');
  });

  it('explains why another computer cannot create one', async () => {
    const page = await open(false);
    expect(page.textContent).toContain('only on the computer ChequeLeaf runs on');
    expect(page.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  });
});
