import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

/** Stands in for a screen that a later build step fills in. */
@Component({
  selector: 'cl-placeholder',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="page-head"><h1>{{ title }}</h1></div><p class="muted">This screen is not built yet.</p>`,
})
export class Placeholder {
  protected readonly title: string = inject(ActivatedRoute).snapshot.data['title'] ?? '';
}
