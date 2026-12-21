import { CanDeactivateFn } from '@angular/router';

export interface HoldsUnsavedChanges {
  hasUnsavedChanges(): boolean;
  unsavedMessage?(): string;
}

/** Asks before leaving a screen whose changes have not been saved. */
export const unsavedGuard: CanDeactivateFn<HoldsUnsavedChanges> = (screen) =>
  !screen.hasUnsavedChanges() || confirm(screen.unsavedMessage?.() ?? 'This layout has changes that are not saved. Leave without saving them?');
