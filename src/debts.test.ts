import { describe, expect, it } from 'vitest';
import { accountBalances, netSaved, totals } from './balances';
import {
  addPerson,
  debtReminders,
  debtTotals,
  debtTransferLabel,
  deletePerson,
  personTransactionCount,
  updatePerson,
  equalShares,
  setPersonDue,
  splitBill,
} from './debts';
import { ValidationError } from './errors';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

function setup(): AppData {
  let data = createDefaultData();
  data = { ...data, sources: data.sources.map((s) => (s.id === 'bank' ? { ...s, openingBalance: 5_000_000 } : s)) };
  data = addPerson(data, { name: 'Nam', owed: 0 }, 'nam');
  data = addPerson(data, { name: 'Lan', owed: 0 }, 'lan');
  return data;
}

const move = (data: AppData, from: string, to: string, amount: number, date = '2026-12-01') =>
  addTransaction(data, { type: 'transfer', amount, date, categoryId: '', sourceId: from, toSourceId: to, note: '' });

describe('lending and borrowing', () => {
  it('lending lowers spendable but not net worth', () => {
    const before = totals(setup());
    const data = move(setup(), 'bank', 'nam', 500_000);
    expect(totals(data).spendable).toBe(before.spendable - 500_000);
    expect(totals(data).netWorth).toBe(before.netWorth);
    expect(debtTotals(data)).toEqual({ owedToYou: 500_000, youOwe: 0 });
    expect(totals(data).lentOut).toBe(500_000);
    expect(totals(data).setAside).toBe(before.setAside);
  });

  it('borrowing does not raise spendable', () => {
    const before = totals(setup()).spendable;
    const data = move(setup(), 'lan', 'bank', 2_000_000);
    expect(accountBalances(data).bank).toBe(7_000_000);
    expect(totals(data).spendable).toBe(before);
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 2_000_000 });
  });

  it('is neither spending nor saving', () => {
    const data = move(move(setup(), 'bank', 'nam', 500_000), 'lan', 'bank', 2_000_000);
    expect(netSaved(data, data.transactions)).toBe(0);
  });

  it('labels each move by who owed whom before', () => {
    let data = move(setup(), 'bank', 'nam', 500_000, '2026-12-01');
    data = move(data, 'nam', 'bank', 200_000, '2026-12-02');
    data = move(data, 'lan', 'bank', 1_000_000, '2026-12-03');
    data = move(data, 'bank', 'lan', 1_000_000, '2026-12-04');
    expect(data.transactions.map((t) => debtTransferLabel(data, t))).toEqual([
      'Cho Nam vay',
      'Nam trả nợ',
      'Vay Lan',
      'Trả nợ Lan',
    ]);
  });

  it('keeps debts that existed before using the app', () => {
    const data = addPerson(createDefaultData(), { name: 'Huy', owed: -300_000 }, 'huy');
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 300_000 });
  });
});

describe('splitBill', () => {
  const dinner = {
    type: 'expense' as const,
    amount: 1_000_000,
    date: '2026-12-01',
    categoryId: 'friends.parties',
    sourceId: 'bank',
    note: 'Lẩu',
  };

  it('records only my share as spending, the rest as owed to me', () => {
    const data = splitBill(setup(), dinner, 400_000, [
      { personId: 'nam', amount: 300_000 },
      { personId: 'lan', amount: 300_000 },
    ]);
    expect(data.transactions.filter((t) => t.type === 'expense').map((t) => t.amount)).toEqual([400_000]);
    expect(accountBalances(data)).toMatchObject({ bank: 4_000_000, nam: 300_000, lan: 300_000 });
    expect(data.transactions[1]).toMatchObject({ note: 'Chia bill: Lẩu', toSourceId: 'nam' });
  });

  it('needs the parts to add up', () => {
    expect(() => splitBill(setup(), dinner, 400_000, [{ personId: 'nam', amount: 300_000 }])).toThrow(ValidationError);
  });

  it('splits equally to the thousand, the remainder to the first', () => {
    expect(equalShares(1_000_000, 3)).toEqual([334_000, 333_000, 333_000]);
    expect(equalShares(1_000_000, 4)).toEqual([250_000, 250_000, 250_000, 250_000]);
  });
});

describe('debtReminders', () => {
  it('reminds 3 days before the agreed date, while something is owed', () => {
    let data = setPersonDue(move(setup(), 'bank', 'nam', 500_000), 'nam', '2026-12-10');
    expect(debtReminders(data, '2026-12-06')).toHaveLength(0);
    expect(debtReminders(data, '2026-12-07')[0]).toMatchObject({ balance: 500_000, daysLeft: 3 });
    data = move(data, 'nam', 'bank', 500_000, '2026-12-08');
    expect(debtReminders(data, '2026-12-08')).toHaveLength(0);
  });
});

describe('computeSplit (form)', () => {
  it('splits equally with me, honours typed shares, and checks the total', async () => {
    const { computeSplit } = await import('./components/SplitBill');
    const rows = [
      { key: '1', personId: 'nam', text: '' },
      { key: '2', newName: 'Huy', text: '' },
    ];
    expect(computeSplit({ rows, includeMe: true }, 1_000_000)).toEqual({
      myShare: 334_000,
      parts: [
        { personId: 'nam', newName: undefined, amount: 333_000 },
        { personId: undefined, newName: 'Huy', amount: 333_000 },
      ],
      balanced: true,
    });
    const typed = computeSplit({ rows: [{ ...rows[0], text: '500000' }, rows[1]], includeMe: true }, 1_000_000);
    expect([typed.myShare, typed.parts[0].amount, typed.parts[1].amount]).toEqual([250_000, 500_000, 250_000]);
    expect(computeSplit({ rows, includeMe: false }, 1_000_000)).toMatchObject({ myShare: 0, balanced: true });
  });
});

describe('debtActionOf', () => {
  it('reads the action from who owed whom', async () => {
    const { debtActionOf } = await import('./debts');
    const base = setup();
    const lend = { type: 'transfer' as const, amount: 1, date: '2026-12-01', categoryId: '', sourceId: 'bank', toSourceId: 'nam', note: '' };
    expect(debtActionOf(base, lend)).toBe('lend');
    expect(debtActionOf(base, { ...lend, sourceId: 'nam', toSourceId: 'bank' })).toBe('borrow');
    const owed = move(base, 'bank', 'nam', 500_000);
    expect(debtActionOf(owed, { ...lend, sourceId: 'nam', toSourceId: 'bank' })).toBe('collect');
    expect(debtActionOf(owed, owed.transactions[0], owed.transactions[0])).toBe('lend');
    expect(debtActionOf(base, { ...lend, toSourceId: 'cash' })).toBeNull();
  });
});

describe('paying back a debt the app never recorded', () => {
  it('adds the old debt first, so the payment settles it', async () => {
    const { recordUnrecordedDebt, unrecordedDebt, debtTotals } = await import('./debts');
    // I owed Lan 2tr from before the app; I pay 1.5tr back.
    let data = setup();
    expect(unrecordedDebt(data, 'lan', 'repay', 1_500_000)).toBe(1_500_000);
    data = move(recordUnrecordedDebt(data, 'lan', 'repay', 1_500_000), 'bank', 'lan', 1_500_000);
    expect(accountBalances(data).lan).toBe(0);
    expect(debtTransferLabel(data, data.transactions[0])).toBe('Trả nợ Lan');
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 0 });

    // Nam owes 300k on the books but pays back 500k: 200k was never recorded.
    data = move(setup(), 'bank', 'nam', 300_000);
    expect(unrecordedDebt(data, 'nam', 'collect', 500_000)).toBe(200_000);
    data = move(recordUnrecordedDebt(data, 'nam', 'collect', 500_000), 'nam', 'bank', 500_000);
    expect(accountBalances(data).nam).toBe(0);
    expect(unrecordedDebt(data, 'nam', 'lend', 500_000)).toBe(0);
  });
});

describe('more debt cases', () => {
  const repayInput = (amount: number, from = 'bank', to = 'lan') => ({
    type: 'transfer' as const,
    amount,
    date: '2026-12-05',
    categoryId: '',
    sourceId: from,
    toSourceId: to,
    note: '',
  });

  it('splits a collection into the debt and interest', async () => {
    const { recordDebtPayment } = await import('./debts');
    // Nam borrowed 1tr and pays back 1.1tr: 100k is interest.
    const lent = move(setup(), 'bank', 'nam', 1_000_000);
    const data = recordDebtPayment(lent, repayInput(1_100_000, 'nam', 'bank'), 'nam', 'collect', 'interest');
    expect(accountBalances(data).nam).toBe(0);
    expect(accountBalances(data).bank).toBe(5_100_000);
    expect(data.transactions.at(-1)).toMatchObject({ type: 'income', amount: 100_000, categoryId: 'interest', sourceId: 'bank' });
  });

  it('records interest paid on a loan as an expense', async () => {
    const { recordDebtPayment } = await import('./debts');
    const borrowed = move(setup(), 'lan', 'bank', 2_000_000);
    const data = recordDebtPayment(borrowed, repayInput(2_050_000), 'lan', 'repay', 'interest');
    expect(accountBalances(data).lan).toBe(0);
    expect(data.transactions.at(-1)).toMatchObject({ type: 'expense', amount: 50_000, categoryId: 'fees.interest' });
  });

  it('lets a debt go without money moving', async () => {
    const { forgiveDebt, debtTotals } = await import('./debts');
    let data = setPersonDue(move(setup(), 'bank', 'nam', 300_000), 'nam', '2026-12-20');
    data = forgiveDebt(data, 'nam', '2026-12-05', 'w1');
    expect(accountBalances(data)).toMatchObject({ nam: 0, bank: 4_700_000 });
    expect(data.transactions.at(-1)).toMatchObject({ id: 'w1', type: 'expense', categoryId: 'gifts', writeOff: true });
    expect(data.sources.find((s) => s.id === 'nam')?.dueDate).toBeUndefined();
    data = forgiveDebt(move(data, 'lan', 'bank', 200_000), 'lan', '2026-12-05');
    expect(data.transactions.at(-1)).toMatchObject({ type: 'income', categoryId: 'gifted', amount: 200_000 });
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 0 });
  });

  it('records someone paying for you as your spending and your debt', async () => {
    const { debtTotals } = await import('./debts');
    const data = addTransaction(setup(), { type: 'expense', amount: 150_000, date: '2026-12-05', categoryId: 'food', sourceId: 'lan', note: '' });
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 150_000 });
    expect(totals(data).spendable).toBe(totals(setup()).spendable - 150_000);
  });

  it('brings up a month-old debt with no date for a few days every month', async () => {
    const { staleDebts } = await import('./debts');
    const data = move(setup(), 'bank', 'nam', 500_000, '2026-11-01');
    expect(staleDebts(data, '2026-11-30')).toEqual([]);
    expect(staleDebts(data, '2026-12-01')[0]).toMatchObject({ balance: 500_000, days: 30 });
    expect(staleDebts(data, '2026-12-04')).toEqual([]);
    expect(staleDebts(data, '2026-12-31')[0]?.days).toBe(60);
    expect(staleDebts(setPersonDue(data, 'nam', '2027-01-15'), '2026-12-01')).toEqual([]);
  });

  it('fixes a repayment that was saved as a loan', async () => {
    const { recordUnrecordedDebt, debtTotals } = await import('./debts');
    // Paid Lan back 35k before old debts were handled: it shows as lending.
    let data = move(setup(), 'bank', 'lan', 35_000);
    expect(debtTotals(data).owedToYou).toBe(35_000);
    data = recordUnrecordedDebt(data, 'lan', 'repay', 35_000, data.transactions[0].id);
    expect(accountBalances(data).lan).toBe(0);
    expect(debtTransferLabel(data, data.transactions[0])).toBe('Trả nợ Lan');
  });
});

describe('fixing a book entered by mistake', () => {
  it('edits the name and the debt from before the app, keeping the due date', () => {
    let data = addPerson(createDefaultData(), { name: 'Huy', owed: 300_000, dueDate: '2026-12-20' }, 'huy');
    data = updatePerson(data, 'huy', { name: 'Huy B', owed: -200_000 });
    const huy = data.sources.find((s) => s.id === 'huy')!;
    expect(huy).toMatchObject({ name: 'Huy B', kind: 'person', openingBalance: -200_000, dueDate: '2026-12-20' });
    expect(debtTotals(data)).toEqual({ owedToYou: 0, youOwe: 200_000 });
  });

  it('deletes the person with their records, and your balance goes back', () => {
    let data = move(setup(), 'bank', 'nam', 500_000);
    data = move(data, 'lan', 'bank', 1_000_000);
    data = {
      ...data,
      templates: [{ id: 't', label: 'Nam', type: 'transfer', amount: 0, categoryId: '', sourceId: 'bank', toSourceId: 'nam', note: '' }],
    };
    expect(personTransactionCount(data, 'nam')).toBe(1);
    const next = deletePerson(data, 'nam');
    expect(next.sources.some((s) => s.id === 'nam')).toBe(false);
    expect(next.transactions).toHaveLength(1);
    expect(next.templates).toHaveLength(0);
    expect(accountBalances(next).bank).toBe(6_000_000);
    expect(debtTotals(next)).toEqual({ owedToYou: 0, youOwe: 1_000_000 });
  });
});
