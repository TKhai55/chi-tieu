import { describe, expect, it } from 'vitest';
import { periodSummary } from './periodSummary';
import { createDefaultData } from './storage';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

/** Payday on the 10th, tracking from 28/11 with 3tr in the bank. */
function setup(): AppData {
  const base = createDefaultData();
  return {
    ...base,
    settings: { ...base.settings, periodStartDay: 10, trackingStart: '2026-11-28' },
    sources: base.sources.map((s) => (s.id === 'bank' ? { ...s, openingBalance: 3_000_000 } : s)),
  };
}

const spend = (data: AppData, date: string, amount: number, categoryId: string) =>
  addTransaction(data, { type: 'expense', amount, date, categoryId, sourceId: 'bank', note: '' } as TransactionInput);

function withSpending(): AppData {
  let data = spend(setup(), '2026-11-28', 500_000, 'food');
  data = spend(data, '2026-12-02', 300_000, 'transport');
  data = spend(data, '2026-12-05', 200_000, 'food');
  data = spend(data, '2026-12-06', 100_000, 'shopping');
  data = spend(data, '2026-12-07', 50_000, 'health');
  // Salary on the first day of the new period does not count as leftover.
  return addTransaction(data, { type: 'income', amount: 20_000_000, date: '2026-12-10', categoryId: 'salary', sourceId: 'bank', note: '' });
}

describe('periodSummary', () => {
  it('sums up the period that just ended during the first week of the next', () => {
    const summary = periodSummary(withSpending(), '2026-12-10')!;
    expect(summary).toMatchObject({
      period: { start: '2026-11-10', end: '2026-12-09' },
      trackedFrom: '2026-11-28',
      income: 0,
      expense: 1_150_000,
      leftover: 1_850_000,
      previousExpense: null,
    });
    expect(summary.top.map((s) => [s.id, s.amount])).toEqual([
      ['food', 700_000],
      ['transport', 300_000],
      ['shopping', 100_000],
    ]);
  });

  it('compares with the period before only when both were tracked in full', () => {
    let data = spend(withSpending(), '2027-01-05', 2_300_000, 'food');
    data = addTransaction(data, { type: 'income', amount: 20_000_000, date: '2027-01-10', categoryId: 'salary', sourceId: 'bank', note: '' });
    expect(periodSummary(data, '2027-01-10')).toMatchObject({ trackedFrom: null, expense: 2_300_000, previousExpense: null });
    data = spend(data, '2027-02-01', 1_000_000, 'food');
    expect(periodSummary(data, '2027-02-10')).toMatchObject({ expense: 1_000_000, previousExpense: 2_300_000 });
  });

  it('shows for a week, and not before tracking or without spending', () => {
    expect(periodSummary(withSpending(), '2026-12-09')).toBeNull(); // period not over yet
    expect(periodSummary(withSpending(), '2026-12-16')).not.toBeNull();
    expect(periodSummary(withSpending(), '2026-12-17')).toBeNull();
    expect(periodSummary(setup(), '2026-12-10')).toBeNull();
    expect(periodSummary(withSpending(), '2026-11-29')).toBeNull();
  });
});
