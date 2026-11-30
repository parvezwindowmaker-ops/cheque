import { TestBed } from '@angular/core/testing';
import { TextMeasure } from './text-measure';

describe('TextMeasure', () => {
  it('gives longer text and larger type a greater width', () => {
    const measure = TestBed.inject(TextMeasure).measureFor('Arial');
    expect(measure('WWWW', 12, false)).toBeGreaterThan(measure('W', 12, false));
    expect(measure('W', 24, false)).toBeGreaterThan(measure('W', 12, false));
    expect(measure('', 12, false)).toBe(0);
  });
});
