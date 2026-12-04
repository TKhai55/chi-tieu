import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import {
  formatPeriod,
  nominalStart,
  periodOf,
  salaryStartSuggestion,
  setPeriodStart,
  setPeriodStartDay,
  shiftKey,
  shiftPeriod,
} from './periods';
import type { Settings } from './types';

const settings = (day = 10, overrides: Record<string, string> = {}): Settings => ({
  periodStartDay: day,
  periodStartOverrides: overrides,
  paydayShift: 'before',
});

describe('periodOf', () => {
  it('runs from the start day to the day before the next start', () => {
    expect(periodOf(settings(), '2026-11-27')).toEqual({
      key: '2026-11',
      start: '2026-11-10',
      end: '2026-12-09',
    });
  });

  it('puts days before the start day in the previous period', () => {
    expect(periodOf(settings(), '2026-12-09').key).toBe('2026-11');
    expect(periodOf(settings(), '2026-12-10').key).toBe('2026-12');
  });

  it('crosses New Year', () => {
    expect(periodOf(settings(), '2027-01-05')).toEqual({
      key: '2026-12',
      start: '2026-12-10',
      end: '2027-01-09',
    });
  });

  it('works with start day 1 (calendar months)', () => {
    expect(periodOf(settings(1), '2026-02-28')).toEqual({
      key: '2026-02',
      start: '2026-02-01',
      end: '2026-02-28',
    });
  });

  it('clamps day 31 to the last day of short months', () => {
    expect(nominalStart('2026-02', 31)).toBe('2026-02-28');
    expect(nominalStart('2028-02', 31)).toBe('2028-02-29');
    expect(periodOf(settings(31), '2026-03-15')).toEqual({
      key: '2026-02',
      start: '2026-02-28',
      end: '2026-03-30',
    });
  });

  it('respects an early override, ending the previous period sooner', () => {
    const s = settings(10, { '2026-12': '2026-12-08' });
    expect(periodOf(s, '2026-12-08').key).toBe('2026-12');
    expect(periodOf(s, '2026-12-07')).toEqual({ key: '2026-11', start: '2026-11-10', end: '2026-12-07' });
  });

  it('respects an override that moves into the previous month', () => {
    const s = settings(1, { '2026-12': '2026-11-28' });
    expect(periodOf(s, '2026-11-29').key).toBe('2026-12');
    expect(periodOf(s, '2026-11-27').end).toBe('2026-11-27');
  });
});

describe('shiftKey and shiftPeriod', () => {
  it('moves across years', () => {
    expect(shiftKey('2026-12', 1)).toBe('2027-01');
    expect(shiftKey('2026-01', -1)).toBe('2025-12');
    expect(shiftPeriod(settings(), periodOf(settings(), '2026-11-27'), -1).start).toBe('2026-10-10');
  });
});

describe('setPeriodStart', () => {
  it('sets and resets an override', () => {
    const s = setPeriodStart(settings(), '2026-12', '2026-12-08');
    expect(s.periodStartOverrides).toEqual({ '2026-12': '2026-12-08' });
    expect(setPeriodStart(s, '2026-12', null).periodStartOverrides).toEqual({});
  });

  it('drops the override when set back to the usual day', () => {
    const s = setPeriodStart(settings(10, { '2026-12': '2026-12-08' }), '2026-12', '2026-12-10');
    expect(s.periodStartOverrides).toEqual({});
  });

  it('rejects dates outside the neighbouring periods', () => {
    expect(() => setPeriodStart(settings(), '2026-12', '2026-11-10')).toThrow(ValidationError);
    expect(() => setPeriodStart(settings(), '2026-12', '2027-01-10')).toThrow(ValidationError);
  });
});

describe('setPeriodStartDay', () => {
  it('accepts 1–31 only', () => {
    expect(setPeriodStartDay(settings(), 25).periodStartDay).toBe(25);
    expect(() => setPeriodStartDay(settings(), 0)).toThrow(ValidationError);
    expect(() => setPeriodStartDay(settings(), 32)).toThrow(ValidationError);
  });
});

describe('salaryStartSuggestion', () => {
  it('suggests starting the next period early', () => {
    expect(salaryStartSuggestion(settings(), '2026-12-08')).toEqual({ key: '2026-12', date: '2026-12-08' });
  });

  it('suggests starting the current period late', () => {
    expect(salaryStartSuggestion(settings(), '2026-12-12')).toEqual({ key: '2026-12', date: '2026-12-12' });
  });

  it('says nothing on the usual day, far away, or when already overridden', () => {
    expect(salaryStartSuggestion(settings(), '2026-12-10')).toBeNull();
    expect(salaryStartSuggestion(settings(), '2026-11-20')).toBeNull();
    expect(salaryStartSuggestion(settings(10, { '2026-12': '2026-12-09' }), '2026-12-08')).toBeNull();
  });
});

describe('formatPeriod', () => {
  it('formats within a year and across New Year', () => {
    expect(formatPeriod(periodOf(settings(), '2026-11-27'))).toBe('10/11 – 09/12/2026');
    expect(formatPeriod(periodOf(settings(), '2026-12-27'))).toBe('10/12/2026 – 09/01/2027');
  });
});
