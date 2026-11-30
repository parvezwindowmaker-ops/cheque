import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session-store';

/** Lets a logged-in user in. A fresh install goes to the setup screen, anyone else to the login screen. */
export const authGuard: CanActivateFn = async () => {
  const store = inject(SessionStore);
  const router = inject(Router);
  await store.load();
  if (!store.hasAccounts()) return router.createUrlTree(['/setup']);
  if (!store.account()) return router.createUrlTree(['/login']);
  return true;
};

/** The login screen makes no sense before the first account exists. */
export const loginGuard: CanActivateFn = async () => {
  const store = inject(SessionStore);
  const router = inject(Router);
  await store.load();
  if (!store.hasAccounts()) return router.createUrlTree(['/setup']);
  if (store.account()) return router.createUrlTree(['/']);
  return true;
};
