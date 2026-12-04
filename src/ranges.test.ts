import { describe, expect, it } from 'vitest';
import {
  lastMonthsRange,
  previousRange,
  rangeHistory,
  rangeLabels,
  resolveRange,
  shiftRange,
  type RangeState,
} from './ranges';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';

const settings = { ...createDefaultData().settings, periodStartDay: 10 };
const at = (kind: RangeState['kind'], anchor = '2026-12-03'): RangeState => ({ kind, anchor });

describe('ranges', () => {
  it('resolves each kind around a date', () => {
    expect(resolveRange(settings, at('period'))).toMatchObject({ start: '2026-11-10', end: '2026-12-09' });
    expect(resolveRange(settings, at('week'))).toMatchObject({ start: '2026-11-30', end: '2026-12-06' });
    expect(resolveRange(settings, at('month'))).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
    expect(resolveRange(settings, at('month', '2027-02-14'))).toMatchObject({ end: '2027-02-28' });
    expect(resolveRange(settings, at('year'))).toMatchObject({ start: '2026-01-01', end: '2026-12-31' });
    expect(resolveRange(settings, { kind: 'custom', anchor: '2026-12-03', start: '2026-11-11', end: '2026-12-10' })).toMatchObject({
      start: '2026-11-11',
      end: '2026-12-10',
    });
    expect(resolveRange(settings, at('all'))).toBeNull();
  });

  it('steps back and forth, and finds the range before', () => {
    expect(resolveRange(settings, shiftRange(settings, at('month'), -1))).toMatchObject({ start: '2026-11-01' });
    expect(resolveRange(settings, shiftRange(settings, at('year'), 1))).toMatchObject({ start: '2027-01-01' });
    expect(resolveRange(settings, shiftRange(settings, at('period'), 1))).toMatchObject({ start: '2026-12-10' });
    expect(previousRange(settings, at('week'))).toMatchObject({ start: '2026-11-23', end: '2026-11-29' });
    expect(previousRange(settings, { kind: 'custom', anchor: '', start: '2026-12-01', end: '2026-12-10' })).toMatchObject({
      start: '2026-11-21',
      end: '2026-11-30',
    });
    expect(previousRange(settings, at('all'))).toBeNull();
  });

  it('labels the current one differently', () => {
    expect(rangeLabels(settings, at('month'), '2026-12-03')).toEqual({ caption: 'Tháng này', label: 'Tháng 12/2026' });
    expect(rangeLabels(settings, at('year', '2025-05-01'), '2026-12-03')).toEqual({ caption: 'Năm', label: 'Năm 2025' });
  });

  it('builds quick ranges that survive short months', () => {
    expect(lastMonthsRange('2026-12-03', 3)).toMatchObject({ start: '2026-09-04', end: '2026-12-03' });
    expect(lastMonthsRange('2027-05-31', 3)).toMatchObject({ start: '2027-03-01', end: '2027-05-31' });
  });

  it('charts a year by month and other kinds by their last six', () => {
    const data = addTransaction(createDefaultData(), {
      type: 'expense',
      amount: 50_000,
      date: '2026-03-15',
      categoryId: 'food',
      sourceId: 'cash',
      note: '',
    });
    const year = rangeHistory(data, at('year'));
    expect(year).toHaveLength(12);
    expect(year[2]).toMatchObject({ label: 'Th3', expense: 50_000 });
    expect(rangeHistory(data, at('week')).map((r) => r.label)).toEqual(['26/10', '02/11', '09/11', '16/11', '23/11', '30/11']);
    expect(rangeHistory(data, { kind: 'custom', anchor: '', start: '2026-01-01', end: '2026-02-01' })).toEqual([]);
  });
});
