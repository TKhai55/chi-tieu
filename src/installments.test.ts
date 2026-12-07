import { describe, expect, it } from 'vitest';
import { totals } from './balances';
import { dailyExclusion } from './budget';
import { paymentShortfall } from './credit';
import { applyInstallmentFees, billingDates, installmentParts, installmentProgress, unbilledInstallments } from './installments';
import { addSource } from './sources';
import { statementInfo } from './statements';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

/** Card A (statement 10, due 25) paid from B (12tr), a 12tr phone on 12 instalments on 05/12. */
function setup(fee = 0): AppData {
  const base = createDefaultData();
  let data: AppData = { ...base, settings: { ...base.settings, trackingStart: '2026-12-01' }, budget: { ...base.budget, mode: 'balance' } };
  data = addSource(data, { name: 'B', kind: 'bank', openingBalance: 3_000_000 }, 'b');
  data = addSource(data, { name: 'A', kind: 'credit_card', openingBalance: 0, paymentSourceId: 'b', statementDay: 10, dueDay: 25 }, 'a');
  return addTransaction(
    data,
    { type: 'expense', amount: 12_000_000, date: '2026-12-05', categoryId: 'shopping', sourceId: 'a', note: 'Điện thoại', installment: { months: 12, feePerMonth: fee } },
    'phone',
  );
}

const card = (data: AppData) => data.sources.find((s) => s.id === 'a')!;

describe('instalments', () => {
  it('splits evenly, the rest on the last part, billed on the statements from the next one', () => {
    expect(installmentParts(1_000_000, 3)).toEqual([333_333, 333_333, 333_334]);
    const data = setup();
    expect(billingDates(data.transactions[0], card(data)).slice(0, 3)).toEqual(['2026-12-10', '2027-01-10', '2027-02-10']);
    expect(unbilledInstallments(data, 'a', '2026-12-05')).toBe(12_000_000);
    expect(unbilledInstallments(data, 'a', '2026-12-11')).toBe(11_000_000);
  });

  it('puts one part on each statement and takes one part a month from the money on hand', () => {
    const data = setup();
    expect(statementInfo(data, card(data), '2026-12-11')).toMatchObject({ amount: 1_000_000, dueDate: '2026-12-25' });
    // Buying does not take the whole 12tr off what can be spent: only the billed part.
    expect(totals(data, '2026-12-06').spendable).toBe(3_000_000);
    expect(totals(data, '2026-12-11').spendable).toBe(2_000_000);
    expect(totals(data, '2026-12-11').netWorth).toBe(3_000_000 - 12_000_000);
    expect(paymentShortfall(data, 'b', '2026-12-11')).toBe(0);
    expect(dailyExclusion(data, data.transactions[0])).toBe('installment');
    expect(installmentProgress(data, card(data), '2027-01-11')[0]).toMatchObject({ billed: 2, left: 10_000_000 });
  });

  it('records the monthly fee once per billed part', () => {
    let data = setup(50_000);
    data = applyInstallmentFees(data, '2027-01-11').data;
    const fees = data.transactions.filter((t) => t.note.startsWith('Phí trả góp'));
    expect(fees.map((t) => [t.date, t.amount])).toEqual([
      ['2026-12-10', 50_000],
      ['2027-01-10', 50_000],
    ]);
    // Deleting a fee does not bring it back; the next part's fee still comes.
    data = { ...data, transactions: data.transactions.filter((t) => t.id !== fees[0].id) };
    expect(applyInstallmentFees(data, '2027-01-20').charged).toBe(0);
    expect(applyInstallmentFees(data, '2027-02-11').charged).toBe(1);
  });
});
