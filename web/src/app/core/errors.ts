import { HttpErrorResponse } from '@angular/common/http';

/** The server's own explanation of a refused request, or a plain fallback. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (err instanceof HttpErrorResponse) {
    if (err.status === 0) return 'The ChequeLeaf server is not reachable.';
    const message = (err.error as { error?: { message?: string } } | null)?.error?.message;
    if (message) return message;
  }
  return fallback;
}

export function errorCode(err: unknown): string | null {
  if (err instanceof HttpErrorResponse) {
    return (err.error as { error?: { code?: string } } | null)?.error?.code ?? null;
  }
  return null;
}
