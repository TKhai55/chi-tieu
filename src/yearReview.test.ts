import { describe, expect, it } from 'vitest';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData, TransactionType } from './types';
import { reviewYear, yearReview } from './yearReview';

function setup(): AppData {
  return addSource(createDefaultData(), { name: 'VCB', kind: 'bank', openingBalance: 0 }, 'v');
}
const add = (data: AppData, date: string, type: TransactionType, amount: number, categoryId: string, note = '') =>
  addTransaction(data, { type, amount, date, categoryId, sourceId: 'v', note });

describe('yearReview', () => {
  it('sums the year, its months and categories, from the first month with records', () => {
    let data = setup();
    data = add(data, '2026-03-10', 'income', 20_000_000, 'salary');
    data = add(data, '2026-03-12', 'expense', 3_000_000, 'food');
    data = add(data, '2026-04-02', 'expense', 1_000_000, 'transport');
    data = add(data, '2026-05-20', 'expense', 9_000_000, 'shopping', 'Laptop');
    data = add(data, '2026-12-01', 'expense', 500_000, 'food');
    const r = yearReview(data, '2026', '2026-12-07')!;
    expect(r).toMatchObject({ partial: true, income: 20_000_000, expense: 13_500_000, months: 10, count: 5, daysRecorded: 5 });
    expect(r.monthlyExpense).toBe(1_350_000);
    expect(r.keptShare).toBeCloseTo(0.325);
    expect(r.topMonth).toEqual({ month: 5, expense: 9_000_000 });
    // December is not over yet: the lowest finished month (no spending in June–November).
    expect(r.lowMonth).toEqual({ month: 6, expense: 0 });
    expect(r.topCategories.map((s) => s.id)).toEqual(['shopping', 'food', 'transport']);
    expect(r.biggest?.note).toBe('Laptop');
    expect(r.previous).toBeNull();
  });

  it('compares with the year before when it has records, and is empty without any', () => {
    let data = add(setup(), '2025-06-01', 'expense', 100_000, 'food');
    data = add(data, '2026-01-05', 'expense', 200_000, 'food');
    expect(yearReview(data, '2026', '2027-01-03')?.previous).toEqual({ income: 0, expense: 100_000 });
    expect(yearReview(data, '2026', '2027-01-03')?.partial).toBe(false);
    expect(yearReview(data, '2024', '2027-01-03')).toBeNull();
  });

  it('looks back at this year in December and last year in January', () => {
    expect(reviewYear('2026-12-07')).toBe('2026');
    expect(reviewYear('2027-01-31')).toBe('2026');
    expect(reviewYear('2027-02-01')).toBeNull();
  });
});
