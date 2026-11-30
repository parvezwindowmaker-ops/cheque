import { describe, expect, it } from 'vitest';
import { dateDigits, isValidIsoDate, postDated } from './date.js';

describe('dates', () => {
  it('splits a date into eight digits, day first', () => {
    expect(dateDigits('2026-01-05')).toEqual(['0', '5', '0', '1', '2', '0', '2', '6']);
  });

  it('rejects dates that do not exist', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('05/01/2026')).toBe(false);
  });

  it('labels today and future dates', () => {
    expect(postDated('2026-11-30', '2026-11-30')).toEqual({ label: 'Today', daysLeft: 0 });
    expect(postDated('2026-12-05', '2026-11-30')).toEqual({ label: 'Post-dated', daysLeft: 5 });
    expect(postDated('2026-11-01', '2026-11-30')).toEqual({ label: '', daysLeft: null });
  });
});
