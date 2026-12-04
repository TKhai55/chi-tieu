import { describe, expect, it } from 'vitest';
import { budgetGroupOf } from './budgetGroups';
import {
  breakdownByChild,
  breakdownByParent,
  forecastPeriod,
  relativeChange,
} from './stats';
import { createDefaultData } from './storage';
import { periodByKey } from './periods';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

function build(items: Partial<TransactionInput>[]): AppData {
  let data = createDefaultData();
  for (const item of items) {
    data = addTransaction(data, {
      type: 'expense',
      amount: 100_000,
      date: '2026-11-15',
      categoryId: 'food',
      sourceId: 'cash',
      note: '',
      ...item,
    } as TransactionInput);
  }
  return data;
}

describe('budgetGroupOf', () => {
  it('uses parent defaults with subcategory exceptions', () => {
    const data = createDefaultData();
    expect(budgetGroupOf(data, 'food.coffee')).toBe('flexible');
    expect(budgetGroupOf(data, 'housing.rent')).toBe('fixed');
    expect(budgetGroupOf(data, 'housing.household')).toBe('flexible');
    expect(budgetGroupOf(data, 'travel')).toBe('off_budget');
  });
});

describe('breakdownByParent', () => {
  it('rolls subcategories up to their parent, largest first, with shares', () => {
    const data = build([
      { categoryId: 'food.coffee', amount: 50_000 },
      { categoryId: 'food', amount: 150_000 },
      { categoryId: 'transport.fuel', amount: 300_000 },
      { type: 'income', categoryId: 'salary', amount: 9_000_000 },
      { type: 'transfer', categoryId: '', toSourceId: 'bank', amount: 1_000_000 },
    ]);
    expect(breakdownByParent(data, data.transactions, 'expense')).toEqual([
      { id: 'transport', amount: 300_000, share: 0.6 },
      { id: 'food', amount: 200_000, share: 0.4 },
    ]);
    expect(breakdownByParent(data, data.transactions, 'income')).toEqual([
      { id: 'salary', amount: 9_000_000, share: 1 },
    ]);
  });
});

describe('breakdownByChild', () => {
  it('splits a parent into subcategories, keeping untagged under the parent id', () => {
    const data = build([
      { categoryId: 'food.coffee', amount: 30_000 },
      { categoryId: 'food.coffee', amount: 20_000 },
      { categoryId: 'food', amount: 150_000 },
      { categoryId: 'transport', amount: 999_000 },
    ]);
    expect(breakdownByChild(data, data.transactions, 'food')).toEqual([
      { id: 'food', amount: 150_000, share: 0.75 },
      { id: 'food.coffee', amount: 50_000, share: 0.25 },
    ]);
  });
});

describe('relativeChange', () => {
  it('handles a zero base', () => {
    expect(relativeChange(120, 100)).toBeCloseTo(0.2);
    expect(relativeChange(50, 0)).toBeNull();
  });
});

describe('forecastPeriod', () => {
  const period = periodByKey(createDefaultData().settings, '2026-11'); // 10/11 – 09/12, 30 days

  it('extrapolates only flexible spending', () => {
    const data = build([
      { date: '2026-11-10', categoryId: 'housing.rent', amount: 5_000_000 },
      { date: '2026-11-11', categoryId: 'food', amount: 1_000_000 },
      { date: '2026-11-12', categoryId: 'travel', amount: 2_000_000 },
      { date: '2026-11-15', categoryId: 'food', amount: 999_999 }, // after "today": ignored
    ]);
    const f = forecastPeriod(data, period, '2026-11-14')!;
    expect(f.daysElapsed).toBe(5);
    expect(f.daysLeft).toBe(25);
    expect(f.spent).toBe(8_000_000);
    expect(f.dailyPace).toBe(200_000);
    expect(f.projected).toBe(13_000_000);
  });

  it('counts days only from when tracking started', () => {
    let data = build([{ date: '2026-11-28', categoryId: 'food', amount: 300_000 }]);
    data = { ...data, settings: { ...data.settings, trackingStart: '2026-11-28' } };
    const f = forecastPeriod(data, period, '2026-11-30')!;
    expect(f.daysElapsed).toBe(3);
    expect(f.dailyPace).toBe(100_000);
  });

  it('needs a few days of data and the current period', () => {
    const data = build([]);
    expect(forecastPeriod(data, period, '2026-11-11')).toBeNull();
    expect(forecastPeriod(data, period, '2026-12-15')).toBeNull();
  });
});
