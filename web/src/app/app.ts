import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PrintSheet } from './print/print-sheet';

@Component({
  selector: 'cl-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, PrintSheet],
  template: `<router-outlet /><cl-print-sheet />`,
})
export class App {}
