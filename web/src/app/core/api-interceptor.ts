import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { SessionStore } from './session-store';

const READ_ONLY = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Adds the anti-forgery token to every change, and returns the user to the login screen when the session has ended. */
export const apiInterceptor: HttpInterceptorFn = (request, next) => {
  const store = inject(SessionStore);
  const router = inject(Router);
  const token = store.csrfToken();
  const outgoing = token && !READ_ONLY.has(request.method)
    ? request.clone({ setHeaders: { 'X-CSRF-Token': token } })
    : request;

  return next(outgoing).pipe(
    catchError((err: unknown) => {
      const sessionEnded = err instanceof HttpErrorResponse && err.status === 401
        && request.url.includes('/api/') && !request.url.endsWith('/api/auth/login');
      if (sessionEnded) {
        store.clear();
        void router.navigateByUrl('/login');
      }
      return throwError(() => err);
    }),
  );
};
