import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { ChequeDesign, DesignMark, PrintItem } from '@chequeleaf/shared';

type Mark<K extends DesignMark['kind']> = Extract<DesignMark, { kind: K }>;

/**
 * Draws the items of one cheque side at their millimetre positions.
 * `unit` is the length of one millimetre: '1mm' on paper, a pixel value such as '4px' on screen.
 * The picture is a guide for the screen; the print sheet never passes one. Without a picture, the leaf's printed design
 * (its lines and boxes) can be drawn instead, also for the screen only.
 */
@Component({
  selector: 'cl-cheque-canvas',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="leaf" [style.--u]="unit()" [style.--w]="widthMm()" [style.--h]="heightMm()" [style.font-family]="fontFamily()">
      @if (imageUrl(); as url) {
        <img class="picture" [src]="url" alt="" draggable="false" />
      } @else if (marks(); as m) {
        <svg class="design" data-test="design" [attr.viewBox]="'0 0 ' + widthMm() + ' ' + heightMm()" aria-hidden="true">
          <rect class="paper" x="0" y="0" [attr.width]="widthMm()" [attr.height]="heightMm()" />
          @for (r of m.rects; track $index) {
            <rect class="mark" [attr.x]="r.x" [attr.y]="r.y" [attr.width]="r.w" [attr.height]="r.h" />
          }
          @for (l of m.lines; track $index) {
            <line class="mark" [class.dashed]="l.dashed" [attr.x1]="l.x1" [attr.y1]="l.y1" [attr.x2]="l.x2" [attr.y2]="l.y2" />
          }
          @for (t of m.texts; track $index) {
            <text [attr.x]="t.x" [attr.y]="t.y" [attr.font-size]="t.sizeMm" [attr.text-anchor]="t.anchor">{{ t.text }}</text>
          }
        </svg>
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
    @media print { .picture, .design { display: none !important; } }
    .design { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .design .paper { fill: #f1f6f7; }
    .design .mark { fill: none; stroke: #8c9ba8; stroke-width: 0.25; }
    .design .dashed { stroke-dasharray: 1.2 0.8; }
    .design text { fill: #7a8995; font-family: Arial, sans-serif; }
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
  /** The leaf's printed design, drawn when there is no picture. */
  readonly design = input<ChequeDesign | null>(null);

  protected readonly marks = computed(() => {
    const design = this.imageUrl() ? null : this.design();
    if (!design) return null;
    const of = <K extends DesignMark['kind']>(kind: K) => design.marks.filter((m): m is Mark<K> => m.kind === kind);
    return { rects: of('rect'), lines: of('line'), texts: of('text') };
  });

  protected fontFamily(): string {
    return `"${this.font()}", sans-serif`;
  }
}
