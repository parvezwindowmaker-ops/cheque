import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import type { MeasureMm } from '@chequeleaf/shared';

const MM_PER_PT = 0.3528;
const PX_PER_PT = 96 / 72;
const MM_PER_PX = 25.4 / 96;

/** Measures how wide a piece of text prints, so the app can tell when it will not fit its box. */
@Injectable({ providedIn: 'root' })
export class TextMeasure {
  private readonly ctx: CanvasRenderingContext2D | null = (() => {
    try {
      return inject(DOCUMENT).createElement('canvas').getContext('2d');
    } catch {
      return null;
    }
  })();

  measureFor(font: string): MeasureMm {
    return (text, fontPt, bold) => {
      if (text === '') return 0;
      if (!this.ctx) {
        // No drawing surface (for example under test): estimate from an average letter width.
        return text.length * fontPt * MM_PER_PT * (bold ? 0.6 : 0.55);
      }
      this.ctx.font = `${bold ? '700' : '400'} ${fontPt * PX_PER_PT}px "${font}", sans-serif`;
      return this.ctx.measureText(text).width * MM_PER_PX;
    };
  }
}
