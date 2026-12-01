import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { PrintItem } from '@chequeleaf/shared';

/**
 * Draws the items of one cheque side at their millimetre positions.
 * `unit` is the length of one millimetre: '1mm' on paper, a pixel value such as '4px' on screen.
 * The picture is a guide for the screen; the print sheet never passes one.
 */
@Component({
  selector: 'cl-cheque-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="leaf" [style.--u]="unit()" [style.--w]="widthMm()" [style.--h]="heightMm()" [style.font-family]="fontFamily()">
      @if (imageUrl(); as url) {
        <img class="picture" [src]="url" alt="" draggable="false" />
      }
      @for (item of items(); track item.key) {
        <div
          class="item"
          [class.outlined]="outlines()"
          [class.crossing]="item.kind === 'crossing'"
          [class.center]="item.align === 'center'"
          [class.right]="item.align === 'right'"
          [class.bold]="item.bold"
          [style.--x]="item.xMm"
          [style.--y]="item.yMm"
          [style.--iw]="item.wMm"
          [style.--ih]="item.hMm"
          [style.--pt]="item.fontPt"
          [style.--rot]="item.rotationDeg + 'deg'"
        ><span>{{ item.text }}</span></div>
      }
      <ng-content />
    </div>
  `,
  styles: `
    :host { display: block; }
    .leaf { position: relative; width: calc(var(--u) * var(--w)); height: calc(var(--u) * var(--h)); color: #000; }
    .picture { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; }
    /* The picture is a guide for the screen. It never reaches paper, even if the user prints the screen itself with Ctrl+P. */
    @media print { .picture { display: none !important; } }
    .item {
      position: absolute;
      left: calc(var(--u) * var(--x));
      top: calc(var(--u) * var(--y));
      width: calc(var(--u) * var(--iw));
      height: calc(var(--u) * var(--ih));
      font-size: calc(var(--u) * var(--pt) * 0.3528);
      line-height: 1;
      font-weight: 400;
      white-space: nowrap;
      display: flex;
      align-items: center;
      justify-content: flex-start;
      transform: rotate(var(--rot));
      pointer-events: none;
    }
    .item.bold { font-weight: 700; }
    .item.center { justify-content: center; }
    .item.right { justify-content: flex-end; }
    .item.outlined { outline: calc(var(--u) * 0.15) dashed #777; }
    .crossing span {
      border-top: calc(var(--u) * 0.3) solid currentColor;
      border-bottom: calc(var(--u) * 0.3) solid currentColor;
      padding: calc(var(--u) * 0.8) calc(var(--u) * 2);
    }
  `,
})
export class ChequeCanvas {
  readonly widthMm = input.required<number>();
  readonly heightMm = input.required<number>();
  readonly items = input<PrintItem[]>([]);
  readonly font = input('Arial');
  readonly imageUrl = input<string | null>(null);
  readonly unit = input('1mm');
  readonly outlines = input(false);

  protected fontFamily(): string {
    return `"${this.font()}", sans-serif`;
  }
}
