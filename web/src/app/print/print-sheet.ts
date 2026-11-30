import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ChequeCanvas } from './cheque-canvas';
import { PrintService } from './print-service';

/** The only thing that reaches the paper while a cheque is printing: one leaf-sized page per cheque, text only. */
@Component({
  selector: 'cl-print-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChequeCanvas],
  template: `
    @for (page of service.pages(); track $index) {
      <div class="page">
        <cl-cheque-canvas
          [widthMm]="page.widthMm"
          [heightMm]="page.heightMm"
          [font]="page.font"
          [items]="page.items"
          [outlines]="page.outlines"
          unit="1mm"
        />
      </div>
    }
  `,
  styles: `
    .page { break-after: page; overflow: hidden; }
    .page:last-child { break-after: auto; }
  `,
})
export class PrintSheet {
  protected readonly service = inject(PrintService);
}
