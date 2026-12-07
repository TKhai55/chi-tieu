import { describe, expect, it } from 'vitest';
import { accountBalances } from './balances';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { maturingDeposits, maturityDate, renewDeposit, settleDeposit, termInterest, termStatus } from './termDeposits';
import type { AppData } from './types';

function setup(): AppData {
  return addSource(
    createDefaultData(),
    { name: 'Sổ 6 tháng', kind: 'savings', openingBalance: 100_000_000, term: { start: '2026-06-15', months: 6, rate: 5.2 } },
    's',
  );
}

describe('term deposits', () => {
  it('matures on the same day months later, with simple interest on the actual days', () => {
    expect(maturityDate({ start: '2026-08-31', months: 6, rate: 5 })).toBe('2027-02-28');
    const term = { start: '2026-06-15', months: 6, rate: 5.2 };
    // 183 days: 100tr × 5.2% × 183/365.
    expect(termInterest(100_000_000, term)).toBe(2_607_123);
    expect(termStatus(setup(), setup().sources.find((s) => s.id === 's')!, '2026-12-05')).toMatchObject({ maturity: '2026-12-15', daysLeft: 10 });
  });

  it('reminds from three days before maturity until handled', () => {
    expect(maturingDeposits(setup(), '2026-12-11')).toEqual([]);
    expect(maturingDeposits(setup(), '2026-12-12')).toHaveLength(1);
    expect(maturingDeposits(setup(), '2026-12-20')[0]).toMatchObject({ daysLeft: -5 });
  });

  it('renews with the interest added, or settles back to plain savings', () => {
    const renewed = renewDeposit(setup(), 's', '2026-12-15');
    expect(accountBalances(renewed).s).toBe(102_607_123);
    expect(renewed.sources.find((s) => s.id === 's')?.term?.start).toBe('2026-12-15');
    expect(maturingDeposits(renewed, '2026-12-16')).toEqual([]);
    const settled = settleDeposit(setup(), 's', '2026-12-15');
    expect(accountBalances(settled).s).toBe(102_607_123);
    expect(settled.sources.find((s) => s.id === 's')?.term).toBeUndefined();
    expect(settled.transactions[0]).toMatchObject({ type: 'income', categoryId: 'interest', date: '2026-12-15' });
  });
});
