import { describe, expect, it } from 'vitest';
import {
  accountBalances,
  ADJUSTMENT_NOTE,
  adjustBalance,
  groupedBalances,
  netSaved,
  totals,
  transferLabel,
} from './balances';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

const base: Omit<TransactionInput, 'type' | 'amount' | 'categoryId' | 'sourceId'> = {
  date: '2026-11-27',
  note: '',
};

function setup(): AppData {
  let data = createDefaultData(); // cash, bank
  data = addSource(data, { name: 'MoMo', kind: 'ewallet', openingBalance: 200_000 }, 'momo');
  data = addSource(data, { name: 'Ví Thần Tài', kind: 'savings', openingBalance: 5_000_000 }, 'vtt');
  data = addSource(data, { name: 'Thẻ VIB', kind: 'credit_card', openingBalance: -1_000_000 }, 'vib');
  return data;
}

describe('accountBalances', () => {
  it('applies income, expenses and transfers to the right accounts', () => {
    let data = setup();
    data = addTransaction(data, { ...base, type: 'income', amount: 20_000_000, categoryId: 'salary', sourceId: 'bank' });
    data = addTransaction(data, { ...base, type: 'transfer', amount: 2_000_000, categoryId: '', sourceId: 'bank', toSourceId: 'momo' });
    data = addTransaction(data, { ...base, type: 'expense', amount: 50_000, categoryId: 'food', sourceId: 'momo' });
    data = addTransaction(data, { ...base, type: 'expense', amount: 300_000, categoryId: 'shopping', sourceId: 'vib' });
    // Paying the card back is a transfer into it, not an expense.
    data = addTransaction(data, { ...base, type: 'transfer', amount: 1_300_000, categoryId: '', sourceId: 'bank', toSourceId: 'vib' });

    expect(accountBalances(data)).toEqual({
      cash: 0,
      bank: 16_700_000,
      momo: 2_150_000,
      vtt: 5_000_000,
      vib: 0,
    });
  });
});

describe('totals', () => {
  it('counts debt as negative and leaves savings out of spendable', () => {
    const data = setup();
    expect(totals(data)).toEqual({ netWorth: 4_200_000, spendable: -800_000, setAside: 5_000_000, lentOut: 0 });
  });

  it('leaves investment accounts out of spendable', () => {
    const data = addSource(setup(), { name: 'Vàng', kind: 'investment', openingBalance: 10_000_000 });
    expect(totals(data)).toEqual({ netWorth: 14_200_000, spendable: -800_000, setAside: 15_000_000, lentOut: 0 });
  });

  it('is unchanged by transfers between accounts', () => {
    let data = setup();
    const before = totals(data).netWorth;
    data = addTransaction(data, { ...base, type: 'transfer', amount: 100_000, categoryId: '', sourceId: 'momo', toSourceId: 'cash' });
    expect(totals(data).netWorth).toBe(before);
  });
});

/** setup() with one MoMo expense, so MoMo has history. */
function withMomoHistory(): AppData {
  return addTransaction(
    setup(),
    { ...base, type: 'expense', amount: 10_000, categoryId: 'food', sourceId: 'momo' },
    'coffee',
  );
}

describe('adjustBalance', () => {
  it('just corrects the opening balance of an account with no transactions', () => {
    const data = adjustBalance(setup(), 'momo', 250_000, '2026-11-27');
    expect(data.transactions).toEqual([]);
    expect(data.sources.find((s) => s.id === 'momo')?.openingBalance).toBe(250_000);
  });

  it('records interest when the real balance is higher', () => {
    const data = adjustBalance(withMomoHistory(), 'momo', 202_345, '2026-11-27', 'adj');
    expect(data.transactions.at(-1)).toEqual({
      id: 'adj',
      type: 'income',
      amount: 12_345,
      date: '2026-11-27',
      categoryId: 'interest',
      sourceId: 'momo',
      note: ADJUSTMENT_NOTE,
    });
    expect(accountBalances(data).momo).toBe(202_345);
  });

  it('records an expense when the real balance is lower', () => {
    const data = adjustBalance(withMomoHistory(), 'momo', 140_000, '2026-11-27');
    expect(data.transactions.at(-1)).toMatchObject({ type: 'expense', amount: 50_000, categoryId: 'other' });
    expect(accountBalances(data).momo).toBe(140_000);
  });

  it('works on credit accounts where the balance is debt', () => {
    const data = adjustBalance(setup(), 'vib', -1_200_000, '2026-11-27');
    expect(accountBalances(data).vib).toBe(-1_200_000);
    expect(data.transactions).toEqual([]);
  });

  it('does nothing when there is no difference', () => {
    const data = setup();
    expect(adjustBalance(data, 'momo', 200_000, '2026-11-27')).toBe(data);
  });

  it('folds daily corrections of the same week into one line', () => {
    // MoMo is 190k after the coffee; interest adds 1k a day (Mon 30/11 → Wed 2/12).
    let data = adjustBalance(withMomoHistory(), 'momo', 191_000, '2026-11-30', 'a1');
    data = adjustBalance(data, 'momo', 192_000, '2026-12-01', 'a2');
    data = adjustBalance(data, 'momo', 193_000, '2026-12-02', 'a3');
    const adjustments = data.transactions.filter((t) => t.note === ADJUSTMENT_NOTE);
    expect(adjustments).toEqual([expect.objectContaining({ id: 'a3', type: 'income', amount: 3_000, date: '2026-12-02' })]);
    expect(accountBalances(data).momo).toBe(193_000);
  });

  it('nets a gain and a loss, and starts a new line next week', () => {
    let data = adjustBalance(withMomoHistory(), 'momo', 195_000, '2026-11-30', 'a1');
    data = adjustBalance(data, 'momo', 188_000, '2026-12-01', 'a2');
    expect(data.transactions.filter((t) => t.note === ADJUSTMENT_NOTE)).toEqual([
      expect.objectContaining({ id: 'a2', type: 'expense', amount: 2_000 }),
    ]);
    data = adjustBalance(data, 'momo', 190_000, '2026-12-01', 'a3');
    expect(data.transactions.filter((t) => t.note === ADJUSTMENT_NOTE)).toEqual([]);
    data = adjustBalance(data, 'momo', 191_000, '2026-12-06', 'a4'); // Sunday, same week
    data = adjustBalance(data, 'momo', 192_000, '2026-12-07', 'a5'); // next Monday
    expect(data.transactions.filter((t) => t.note === ADJUSTMENT_NOTE).map((t) => [t.id, t.amount])).toEqual([
      ['a4', 1_000],
      ['a5', 1_000],
    ]);
  });

  it('folds lines recorded before folding existed, per week', async () => {
    const { foldAdjustments } = await import('./balances');
    const adj = (id: string, date: string, type: 'income' | 'expense', amount: number) => ({
      id,
      type,
      amount,
      date,
      categoryId: type === 'income' ? 'interest' : 'other',
      sourceId: 'momo',
      note: ADJUSTMENT_NOTE,
    });
    const data = {
      ...withMomoHistory(),
      transactions: [
        ...withMomoHistory().transactions,
        adj('x1', '2026-11-29', 'expense', 11_000), // Sunday, week of 23/11
        adj('x2', '2026-12-01', 'income', 1_000),
        adj('x3', '2026-12-02', 'income', 1_000),
      ],
    };
    const folded = foldAdjustments(data);
    expect(folded.transactions.filter((t) => t.note === ADJUSTMENT_NOTE).map((t) => [t.id, t.type, t.amount])).toEqual([
      ['x1', 'expense', 11_000],
      ['x3', 'income', 2_000],
    ]);
    expect(accountBalances(folded).momo).toBe(accountBalances(data).momo);
    expect(foldAdjustments(folded)).toBe(folded);
  });

  it('keeps corrections on both sides of payday apart', () => {
    // Payday on the 10th (Thu 10/12): Wed 9/12 and Thu 10/12 share a week, not a period.
    let data = adjustBalance(withMomoHistory(), 'momo', 191_000, '2026-12-09', 'a1');
    data = adjustBalance(data, 'momo', 192_000, '2026-12-10', 'a2');
    expect(data.transactions.filter((t) => t.note === ADJUSTMENT_NOTE).map((t) => t.id)).toEqual(['a1', 'a2']);
  });
});

describe('spending vs set-aside money', () => {
  /** setup() plus a bank account kept only as an emergency reserve. */
  function withReserve(): AppData {
    return addSource(
      setup(),
      { name: 'Ngân hàng – Dự phòng', kind: 'bank', openingBalance: 10_000_000, spendable: false },
      'reserve',
    );
  }

  it('leaves reserve accounts out of spendable and counts them as set aside', () => {
    // setup(): cash 0, bank 0, momo 200k, savings 5tr, VIB −1tr
    expect(totals(withReserve())).toEqual({
      netWorth: 14_200_000,
      spendable: -800_000,
      setAside: 15_000_000,
      lentOut: 0,
    });
  });

  it('names transfers by what they do to spending money', () => {
    let data = withReserve();
    const transfer = (from: string, to: string, id: string) => {
      data = addTransaction(data, { ...base, type: 'transfer', amount: 1_000_000, categoryId: '', sourceId: from, toSourceId: to }, id);
      return data.transactions.find((t) => t.id === id)!;
    };
    expect(transferLabel(data, transfer('bank', 'vtt', 'a'))).toBe('Gửi tiết kiệm');
    expect(transferLabel(data, transfer('bank', 'reserve', 'b'))).toBe('Để dành dự phòng');
    expect(transferLabel(data, transfer('reserve', 'bank', 'c'))).toBe('Lấy từ dự phòng');
    expect(transferLabel(data, transfer('vtt', 'momo', 'd'))).toBe('Rút tiết kiệm');
    expect(transferLabel(data, transfer('bank', 'vib', 'e'))).toBe('Trả nợ thẻ/ví');
    expect(transferLabel(data, transfer('bank', 'momo', 'f'))).toBe('Chuyển tiền');
    // saved 2tr (a, b), took back 2tr (c, d)
    expect(netSaved(data, data.transactions)).toBe(0);
  });

  it('counts salary paid into a reserve as put aside, so moving it on to spend is not taking back', () => {
    let data = addTransaction(withReserve(), { ...base, type: 'income', amount: 17_000_000, categoryId: 'salary', sourceId: 'reserve' });
    data = addTransaction(data, { ...base, type: 'transfer', amount: 14_000_000, categoryId: '', sourceId: 'reserve', toSourceId: 'bank' });
    expect(netSaved(data, data.transactions)).toBe(3_000_000);
  });

  it('sums accounts that are one real account split in two', () => {
    expect(groupedBalances(withReserve())).toEqual([
      { name: 'Ngân hàng', total: 10_000_000, count: 2 },
    ]);
  });
});
