import { describe, expect, it } from 'vitest';
import { accountBalances, totals } from './balances';
import { applyOnboarding, needsOnboarding, skipOnboarding } from './onboarding';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';

describe('first run', () => {
  it('is shown only for a brand-new app', () => {
    // A fresh install already has today as its tracking start.
    const fresh = { ...createDefaultData(), settings: { ...createDefaultData().settings, trackingStart: '2026-12-04' } };
    expect(needsOnboarding(fresh)).toBe(true);
    expect(needsOnboarding(skipOnboarding(fresh, '2026-12-04'))).toBe(false);
    const used = addTransaction(fresh, { type: 'expense', amount: 1000, date: '2026-12-04', categoryId: 'food', sourceId: 'cash', note: '' });
    expect(needsOnboarding(used)).toBe(false);
  });

  it('sets payday, balances from today and the money-on-hand budget', () => {
    const data = applyOnboarding(
      createDefaultData(),
      5,
      [
        { name: 'Tiền mặt', kind: 'cash', amount: 500_000 },
        { name: 'Vietcombank', kind: 'bank', amount: 8_000_000 },
        { name: 'MoMo', kind: 'ewallet', amount: 300_000 },
        { name: 'Thẻ VIB', kind: 'credit_card', amount: 1_200_000 },
        { name: '  ', kind: 'savings', amount: 9 },
      ],
      '2026-12-04',
    );
    expect(data.settings).toMatchObject({ periodStartDay: 5, trackingStart: '2026-12-04' });
    expect(data.budget.mode).toBe('balance');
    expect(data.sources.map((s) => [s.id === 'cash' || s.id === 'bank' ? s.id : 'new', s.name])).toEqual([
      ['cash', 'Tiền mặt'],
      ['bank', 'Vietcombank'],
      ['new', 'MoMo'],
      ['new', 'Thẻ VIB'],
    ]);
    expect(accountBalances(data).bank).toBe(8_000_000);
    // The card's debt counts against what can be spent.
    expect(totals(data).spendable).toBe(500_000 + 8_000_000 + 300_000 - 1_200_000);
    expect(needsOnboarding(data)).toBe(false);
  });
});
