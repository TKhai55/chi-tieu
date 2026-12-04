import { describe, expect, it } from 'vitest';
import { addSource } from './sources';
import {
  applyCardFees,
  balanceAt,
  dueDateFor,
  lastStatementDate,
  paymentReminders,
  statementInfo,
} from './statements';
import { createDefaultData } from './storage';
import { addTransaction, deleteTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

/** Card VIB: statement on the 20th, due on the 5th, owed 3tr when tracking began (28/11). */
function setup(): AppData {
  const base = createDefaultData();
  const data = addSource(
    { ...base, settings: { ...base.settings, trackingStart: '2026-11-15' } },
    { name: 'VIB', kind: 'credit_card', openingBalance: -3_000_000, statementDay: 20, dueDay: 5 },
    'vib',
  );
  return data;
}

const spend = (data: AppData, date: string, amount: number, sourceId = 'vib') =>
  addTransaction(data, { type: 'expense', amount, date, categoryId: 'food', sourceId, note: '' } as TransactionInput);
const pay = (data: AppData, date: string, amount: number) =>
  addTransaction(data, { type: 'transfer', amount, date, categoryId: '', sourceId: 'bank', toSourceId: 'vib', note: '' });

const card = (data: AppData, id = 'vib') => data.sources.find((s) => s.id === id)!;

describe('statement dates', () => {
  it('closes at the end of the statement day and clamps short months', () => {
    expect(lastStatementDate(20, '2026-12-01')).toBe('2026-11-20');
    expect(lastStatementDate(20, '2026-12-20')).toBe('2026-11-20');
    expect(lastStatementDate(20, '2026-12-21')).toBe('2026-12-20');
    expect(lastStatementDate(31, '2027-03-05')).toBe('2027-02-28');
  });

  it('is due on the first due day after the statement', () => {
    expect(dueDateFor(5, '2026-11-20')).toBe('2026-12-05');
    expect(dueDateFor(5, '2026-12-20')).toBe('2027-01-05');
    expect(dueDateFor(25, '2026-11-10')).toBe('2026-11-25');
    expect(dueDateFor(10, '2026-11-10')).toBe('2026-12-10');
  });
});

describe('statementInfo', () => {
  it('puts the debt owed when tracking began into the cycle open then', () => {
    // Statement on the 10th, due on the 25th; started on 28/11 owing 2tr.
    const base = createDefaultData();
    let data = addSource(
      { ...base, settings: { ...base.settings, trackingStart: '2026-11-28' } },
      { name: 'Thẻ', kind: 'credit_card', openingBalance: -2_027_000, statementDay: 10, dueDay: 25 },
      'c',
    );
    data = spend(data, '2026-12-02', 394_000, 'c');
    expect(statementInfo(data, card(data, 'c'), '2026-12-03')).toMatchObject({
      statementDate: '2026-11-10',
      amount: 0,
      cycleEnd: '2026-12-10',
      cycleOwed: 2_421_000,
      cycleDueDate: '2026-12-25',
    });
    const after = statementInfo(data, card(data, 'c'), '2026-12-11')!;
    expect(after).toMatchObject({ statementDate: '2026-12-10', amount: 2_421_000, dueDate: '2026-12-25', cycleOwed: 0 });
  });

  it('shows what the last statement owes and what is left', () => {
    let data = spend(setup(), '2026-11-18', 500_000); // before the 20/11 statement
    data = spend(data, '2026-11-25', 200_000); // next cycle
    const info = statementInfo(data, card(data), '2026-12-01')!;
    expect(info).toMatchObject({
      statementDate: '2026-11-20',
      amount: 3_500_000,
      paid: 0,
      remaining: 3_500_000,
      dueDate: '2026-12-05',
      daysLeft: 4,
      cycleStart: '2026-11-21',
      cycleEnd: '2026-12-20',
      cycleSpent: 200_000,
      cycleOwed: 200_000,
      cycleDueDate: '2027-01-05',
    });
    expect(balanceAt(data, 'vib', '2026-11-20')).toBe(-3_500_000);
  });

  it('counts payments after the statement, partial or full', () => {
    const data = pay(spend(setup(), '2026-11-18', 500_000), '2026-11-28', 1_000_000);
    expect(statementInfo(data, card(data), '2026-12-01')!.remaining).toBe(2_500_000);
    const full = pay(data, '2026-12-02', 2_500_000);
    expect(statementInfo(full, card(full), '2026-12-02')!.remaining).toBe(0);
  });

  it('ignores pending automatic payments until they are actually made', () => {
    const data = addTransaction(setup(), {
      type: 'transfer',
      amount: 3_000_000,
      date: '2026-11-28',
      categoryId: '',
      sourceId: 'bank',
      toSourceId: 'vib',
      note: '',
    });
    const pending = { ...data, transactions: data.transactions.map((t) => ({ ...t, pending: true })) };
    expect(statementInfo(pending, card(pending), '2026-12-01')!.remaining).toBe(3_000_000);
  });
});

describe('auto-mode card: confirming pending payments settles the statement', () => {
  it('marks only payments dated up to the statement as made', async () => {
    const { markCardTransfersDone } = await import('./credit');
    const pendingPay = (data: AppData, date: string, amount: number) => {
      const next = pay(data, date, amount);
      return { ...next, transactions: next.transactions.map((t, i) => (i === next.transactions.length - 1 ? { ...t, pending: true } : t)) };
    };
    let data = pendingPay(setup(), '2026-11-10', 3_000_000); // for the 20/11 statement
    data = pendingPay(data, '2026-11-25', 400_000); // next cycle, not due yet
    expect(statementInfo(data, card(data), '2026-12-01')!.remaining).toBe(3_000_000);
    const done = markCardTransfersDone(data, 'vib', '2026-11-20');
    expect(statementInfo(done, card(done), '2026-12-01')!.remaining).toBe(0);
    expect(done.transactions.filter((t) => t.pending)).toHaveLength(1);
  });
});

describe('paymentReminders', () => {
  it('reminds within 5 days of the due date and when overdue', () => {
    expect(paymentReminders(setup(), '2026-11-29')).toHaveLength(0); // 6 days left
    expect(paymentReminders(setup(), '2026-11-30')).toHaveLength(1);
    expect(paymentReminders(setup(), '2026-12-08')[0].info.daysLeft).toBe(-3);
    expect(paymentReminders(pay(setup(), '2026-12-01', 3_000_000), '2026-12-02')).toHaveLength(0);
  });
});

describe('applyCardFees (MoMo pay-later 30k when used)', () => {
  function momo(): AppData {
    return addSource(setup(), { name: 'MoMo Ví Trả Sau', kind: 'paylater', openingBalance: 0, statementDay: 20, dueDay: 5, periodFee: 30_000 }, 'mpl');
  }

  it('charges once per statement period that had spending', () => {
    const used = spend(momo(), '2026-11-25', 100_000, 'mpl');
    const first = applyCardFees(used, '2026-12-21');
    expect(first.charged).toHaveLength(1);
    expect(first.data.transactions.find((t) => t.feeFor)).toMatchObject({
      amount: 30_000,
      date: '2026-12-20',
      categoryId: 'fees.paylater',
      sourceId: 'mpl',
      feeFor: 'mpl:2026-12-20',
    });
    expect(applyCardFees(first.data, '2026-12-22').charged).toHaveLength(0);
  });

  it('skips periods without spending', () => {
    expect(applyCardFees(momo(), '2026-12-21').charged).toHaveLength(0);
  });

  it('does not add a fee back after the user deletes it', () => {
    const first = applyCardFees(spend(momo(), '2026-11-25', 100_000, 'mpl'), '2026-12-21').data;
    const feeId = first.transactions.find((t) => t.feeFor)!.id;
    expect(applyCardFees(deleteTransaction(first, feeId), '2026-12-22').charged).toHaveLength(0);
  });
});
