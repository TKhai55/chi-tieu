import { describe, expect, it } from 'vitest';
import { accountBalances, adjustBalance, coverFromReserve, netSaved, realBalance, totals, transferLabel } from './balances';
import { dailyExclusion } from './budget';
import { cardUsage, heldForCards, markCardTransfersDone, paymentShortfall, topUpNeeds } from './credit';
import { addSource, updateSource } from './sources';
import { createDefaultData } from './storage';
import {
  addTransaction,
  deleteTransaction,
  linkedTransferId,
  restoreTransaction,
  updateTransaction,
  withLinked,
  type TransactionInput,
} from './transactions';
import type { AppData, CardPayMode } from './types';

/** MoMo with 6tr pays card VIB (limit 42tr, already owes 3tr). */
function setup(mode?: CardPayMode): AppData {
  let data = addSource(createDefaultData(), { name: 'MoMo', kind: 'ewallet', openingBalance: 6_000_000 }, 'momo');
  data = addSource(
    data,
    {
      name: 'VIB',
      kind: 'credit_card',
      openingBalance: -3_000_000,
      creditLimit: 42_000_000,
      paymentSourceId: 'momo',
      cardPayMode: mode,
    },
    'vib',
  );
  return data;
}

const dinner: TransactionInput = {
  type: 'expense',
  amount: 500_000,
  date: '2026-12-01',
  categoryId: 'food',
  sourceId: 'vib',
  note: '',
};

const card = (data: AppData) => data.sources.find((s) => s.id === 'vib')!;

describe('card settings', () => {
  it('stores limit, paying account and mode only on credit kinds', () => {
    const data = setup('reserve');
    expect(card(data)).toMatchObject({ creditLimit: 42_000_000, paymentSourceId: 'momo', cardPayMode: 'reserve' });
    const asBank = updateSource(data, 'vib', { name: 'VIB', kind: 'bank', openingBalance: 0, creditLimit: 1, paymentSourceId: 'momo' });
    expect(card(asBank)).not.toHaveProperty('creditLimit');
    expect(card(asBank)).not.toHaveProperty('paymentSourceId');
  });

  it('rejects paying a card from another card', () => {
    const data = addSource(setup(), { name: 'TPB', kind: 'credit_card', openingBalance: 0 }, 'tpb');
    expect(() =>
      updateSource(data, 'vib', { name: 'VIB', kind: 'credit_card', openingBalance: 0, paymentSourceId: 'tpb' }),
    ).toThrow();
  });
});

describe('auto mode: each card expense records a pending transfer', () => {
  it('adds the transfer from the paying account to the card', () => {
    const data = addTransaction(setup('auto'), dinner, 'e1');
    expect(data.transactions.find((t) => t.id === linkedTransferId('e1'))).toMatchObject({
      type: 'transfer',
      amount: 500_000,
      sourceId: 'momo',
      toSourceId: 'vib',
      linkedExpenseId: 'e1',
      pending: true,
    });
    expect(transferLabel(data, data.transactions[1])).toBe('Trả nợ thẻ/ví');
  });

  it('spends once: spendable drops by the expense only', () => {
    const before = totals(setup('auto')).spendable;
    expect(totals(addTransaction(setup('auto'), dinner, 'e1')).spendable).toBe(before - 500_000);
  });

  it('shows real balances until the transfer is actually made', () => {
    const data = addTransaction(setup('auto'), dinner, 'e1');
    expect(accountBalances(data).momo).toBe(5_500_000); // in this app
    expect(realBalance(data, 'momo')).toBe(6_000_000); // still in MoMo for real
    expect(cardUsage(data, card(data))).toMatchObject({ used: 3_500_000, available: 38_500_000, toTransfer: 500_000 });
    const done = markCardTransfersDone(data, 'vib');
    expect(realBalance(done, 'momo')).toBe(5_500_000);
    expect(cardUsage(done, card(done))).toMatchObject({ used: 3_000_000, toTransfer: 0 });
  });

  it('follows edits and deletes of the expense', () => {
    let data = addTransaction(setup('auto'), dinner, 'e1');
    data = updateTransaction(data, 'e1', { ...dinner, amount: 650_000, date: '2026-12-02' });
    expect(data.transactions.find((t) => t.id === linkedTransferId('e1'))).toMatchObject({
      amount: 650_000,
      date: '2026-12-02',
    });
    const moved = updateTransaction(data, 'e1', { ...dinner, sourceId: 'cash' });
    expect(moved.transactions.some((t) => t.id === linkedTransferId('e1'))).toBe(false);
    expect(deleteTransaction(data, 'e1').transactions).toEqual([]);
  });

  it('restores both on undo', () => {
    const data = addTransaction(setup('auto'), dinner, 'e1');
    const removed = withLinked(data, 'e1');
    let after = deleteTransaction(data, 'e1');
    for (const { transaction, index } of removed) after = restoreTransaction(after, transaction, index);
    expect(after.transactions).toEqual(data.transactions);
  });

  it('does nothing without a paying account', () => {
    const data = addSource(createDefaultData(), { name: 'VIB', kind: 'credit_card', openingBalance: 0 }, 'vib');
    expect(addTransaction(data, dinner, 'e1').transactions).toHaveLength(1);
  });

  it('corrects balances against the real amount, pending payments included', () => {
    const data = addTransaction(setup('auto'), dinner, 'e1');
    // MoMo app shows 6tr (the 500k has not moved yet): nothing to adjust.
    expect(adjustBalance(data, 'momo', 6_000_000, '2026-12-01')).toBe(data);
  });

  it('turning to reserve drops payments not made yet', () => {
    const data = addTransaction(setup('auto'), dinner, 'e1');
    const held = updateSource(data, 'vib', { ...card(data), cardPayMode: 'reserve' });
    expect(held.transactions.map((t) => t.id)).toEqual(['e1']);
    expect(accountBalances(held).momo).toBe(6_000_000);
  });

  it('warns when the paying account cannot cover it', () => {
    // The card owes 3tr + 7tr; MoMo really has 6tr.
    const big = addTransaction(setup('auto'), { ...dinner, amount: 7_000_000 }, 'e1');
    expect(paymentShortfall(big, 'momo')).toBe(4_000_000);
  });
});

describe('topUpNeeds: card A paid from B, B filled from C', () => {
  function threeAccounts(mode?: CardPayMode): AppData {
    // MoMo (B) holds exactly what VIB (A) owes; Bank (C) tops it up.
    let data = updateSource(setup(mode), 'momo', { name: 'MoMo', kind: 'ewallet', openingBalance: 3_000_000 });
    data = addSource(data, { name: 'Bank', kind: 'bank', openingBalance: 10_000_000 }, 'c');
    return data;
  }

  it('asks to move what the card spending left uncovered, in either mode', () => {
    for (const mode of ['auto', 'reserve'] as const) {
      const data = addTransaction(threeAccounts(mode), dinner, 'e1');
      expect(topUpNeeds(data)).toMatchObject([{ payer: { id: 'momo' }, owed: 3_500_000, short: 500_000 }]);
    }
  });

  it('suggests the account used last time and clears once topped up', () => {
    let data = addTransaction(threeAccounts(), dinner, 'e1');
    expect(topUpNeeds(data)[0].from).toBeNull();
    data = addTransaction(data, { ...dinner, type: 'transfer', categoryId: '', sourceId: 'c', toSourceId: 'momo', amount: 500_000 });
    expect(topUpNeeds(data)).toEqual([]);
    data = addTransaction(data, { ...dinner, amount: 200_000 }, 'e2');
    expect(topUpNeeds(data)[0]).toMatchObject({ short: 200_000, from: { id: 'c' } });
  });
});

describe('card with a surplus (paid in more than spent)', () => {
  it('shows the surplus and uses it before owing', () => {
    let data = updateSource(setup(), 'vib', {
      name: 'VIB',
      kind: 'credit_card',
      openingBalance: 1_000_000,
      creditLimit: 42_000_000,
    });
    expect(cardUsage(data, card(data))).toMatchObject({ used: 0, surplus: 1_000_000, available: 42_000_000 });
    data = addTransaction(data, { ...dinner, amount: 1_500_000 }, 'e1');
    expect(cardUsage(data, card(data))).toMatchObject({ used: 500_000, surplus: 0 });
    // Spendable counts the surplus as money: 6tr MoMo + 1tr in card − 1.5tr spent.
    expect(totals(data).spendable).toBe(5_500_000);
  });
});

describe('reserve mode (default): money stays, shown as held', () => {
  it('is the default, and older cards that used auto keep it', async () => {
    const { normalizeData } = await import('./storage');
    expect(addTransaction(setup(), dinner, 'e1').transactions).toHaveLength(1);
    const old = addTransaction(setup('auto'), dinner, 'e1');
    const unstated = { ...old, sources: old.sources.map(({ cardPayMode: _m, ...s }) => s) };
    expect(normalizeData(unstated).sources.find((s) => s.id === 'vib')?.cardPayMode).toBe('auto');
    const unused = { ...setup(), sources: setup().sources.map(({ cardPayMode: _m, ...s }) => s) };
    expect(normalizeData(unused).sources.find((s) => s.id === 'vib')?.cardPayMode).toBeUndefined();
  });

  it('holds what the card owes in the paying account', () => {
    const data = addTransaction(setup('reserve'), dinner, 'e1');
    expect(data.transactions).toHaveLength(1);
    expect(accountBalances(data).momo).toBe(6_000_000);
    expect(heldForCards(data, 'momo')).toBe(3_500_000);
    expect(paymentShortfall(data, 'momo')).toBe(0);
  });

  it('releases the hold when the card is paid', () => {
    let data = addTransaction(setup('reserve'), dinner, 'e1');
    data = addTransaction(data, { ...dinner, type: 'transfer', categoryId: '', sourceId: 'momo', toSourceId: 'vib', amount: 3_500_000 });
    expect(heldForCards(data, 'momo')).toBe(0);
    expect(accountBalances(data).momo).toBe(2_500_000);
  });
});

describe('a reserve that also pays the card', () => {
  /** Bank C (10tr, spending money), reserve DP (20tr of savings) paying card VIB. */
  function reserve(mode: CardPayMode): AppData {
    let data = addSource(createDefaultData(), { name: 'Bank', kind: 'bank', openingBalance: 10_000_000 }, 'c');
    data = addSource(data, { name: 'Dự phòng', kind: 'bank', openingBalance: 20_000_000, spendable: false }, 'dp');
    return addSource(
      data,
      { name: 'VIB', kind: 'credit_card', openingBalance: 0, paymentSourceId: 'dp', cardPayMode: mode },
      'vib',
    );
  }
  const spend = (data: AppData) => totals(data).spendable;
  const move = (data: AppData, from: string, to: string, amount: number, id?: string) =>
    addTransaction(data, { ...dinner, type: 'transfer', categoryId: '', sourceId: from, toSourceId: to, amount }, id);

  it('counts card spending once, not again when money is moved in for it', () => {
    for (const mode of ['reserve', 'auto'] as const) {
      const start = spend(reserve(mode));
      let data = addTransaction(reserve(mode), { ...dinner, amount: 1_000_000 }, 'e1');
      expect(spend(data)).toBe(start - 1_000_000);
      data = move(data, 'c', 'dp', 1_000_000, 'in1');
      expect(spend(data)).toBe(start - 1_000_000);
      expect(netSaved(data, data.transactions)).toBe(0);
      expect(totals(data).setAside).toBe(20_000_000);
    }
  });

  it('asks to move card spending in even when the savings could cover it', () => {
    let data = addTransaction(reserve('reserve'), { ...dinner, amount: 1_000_000 }, 'e1');
    expect(topUpNeeds(data)).toMatchObject([{ payer: { id: 'dp' }, short: 1_000_000, reserve: true }]);
    data = move(data, 'c', 'dp', 400_000);
    expect(topUpNeeds(data)[0].short).toBe(600_000);
    data = move(data, 'c', 'dp', 600_000);
    expect(topUpNeeds(data)).toEqual([]);
  });

  it('keeps it right after paying the card, and saves what goes in beyond the card', () => {
    let data = addTransaction(reserve('reserve'), { ...dinner, amount: 1_000_000 }, 'e1');
    const after = spend(data);
    data = move(data, 'c', 'dp', 1_000_000);
    data = move(data, 'dp', 'vib', 1_000_000);
    expect(spend(data)).toBe(after);
    data = move(data, 'c', 'dp', 2_000_000);
    expect(spend(data)).toBe(after - 2_000_000);
    expect(netSaved(data, data.transactions)).toBe(2_000_000);
    expect(topUpNeeds(data)).toEqual([]);
  });

  it('money moved in and straight back out is not card money', () => {
    let data = addTransaction(reserve('reserve'), { ...dinner, amount: 1_000_000 }, 'e1');
    const after = spend(data);
    data = move(data, 'c', 'dp', 200_000);
    data = move(data, 'dp', 'c', 500_000);
    expect(spend(data)).toBe(after + 300_000);
    expect(topUpNeeds(data)[0].short).toBe(1_000_000);
    expect(netSaved(data, data.transactions)).toBe(-300_000);
  });

  it('card debt at the start is covered by what the reserve held at the start', () => {
    // The reserve opens holding (almost) what the card already owed.
    let data = addSource(createDefaultData(), { name: 'Bank', kind: 'bank', openingBalance: 10_000_000 }, 'c');
    data = addSource(data, { name: 'Trả thẻ', kind: 'bank', openingBalance: 2_024_000, spendable: false }, 'dp');
    data = addSource(
      data,
      { name: 'VIB', kind: 'credit_card', openingBalance: -2_027_000, paymentSourceId: 'dp', cardPayMode: 'reserve' },
      'vib',
    );
    const start = spend(data);
    expect(start).toBe(10_000_000 - 3_000);
    expect(topUpNeeds(data)).toMatchObject([{ short: 3_000 }]);
    data = move(data, 'c', 'dp', 3_000);
    data = addTransaction(data, { ...dinner, amount: 500_000 }, 'e1');
    data = move(data, 'c', 'dp', 500_000);
    expect(topUpNeeds(data)).toEqual([]);
    // Paying the card off leaves nothing to move in and the spending money as it was.
    data = move(data, 'dp', 'vib', 2_527_000);
    expect(accountBalances(data)).toMatchObject({ dp: 0, vib: 0 });
    expect(topUpNeeds(data)).toEqual([]);
    expect(spend(data)).toBe(start - 500_000);
    expect(netSaved(data, data.transactions)).toBe(0);
  });

  it('card spending paid out of the savings: no spending money used, nothing to move in', () => {
    for (const mode of ['reserve', 'auto'] as const) {
      const start = spend(reserve(mode));
      let data = addTransaction(reserve(mode), { ...dinner, amount: 1_000_000, fromReserve: true }, 'e1');
      expect(data.transactions.find((t) => t.id === 'e1')?.fromReserve).toBe(true);
      expect(spend(data)).toBe(start);
      expect(topUpNeeds(data)).toEqual([]);
      expect(netSaved(data, data.transactions)).toBe(-1_000_000);
      expect(dailyExclusion(data, data.transactions.find((t) => t.id === 'e1')!)).toBe('reserve');
      if (mode === 'reserve') data = move(data, 'dp', 'vib', 1_000_000);
      expect(spend(data)).toBe(start);
      expect(totals(data).setAside).toBe(19_000_000);
      expect(topUpNeeds(data)).toEqual([]);
    }
  });

  it('"Lấy từ dự phòng" marks the card spending not moved in yet', () => {
    let data = addTransaction(reserve('reserve'), { ...dinner, amount: 300_000 }, 'e1');
    data = move(data, 'c', 'dp', 300_000);
    data = addTransaction(data, { ...dinner, amount: 700_000, date: '2026-12-02' }, 'e2');
    const start = spend(data);
    const covered = coverFromReserve(data, 'dp');
    expect(covered).toMatchObject({ ids: ['e2'], amount: 700_000 });
    expect(topUpNeeds(covered.data)).toEqual([]);
    expect(spend(covered.data)).toBe(start + 700_000);
    expect(coverFromReserve(covered.data, 'dp').ids).toEqual([]);
  });

  it('keeps the mark only for card spending paid from a reserve', () => {
    // MoMo is for spending: nothing to take out of savings.
    let data = addTransaction(setup('reserve'), { ...dinner, fromReserve: true }, 'e1');
    expect(data.transactions[0].fromReserve).toBeUndefined();
    data = addTransaction(reserve('reserve'), { ...dinner, sourceId: 'c', fromReserve: true }, 'e2');
    expect(data.transactions.find((t) => t.id === 'e2')?.fromReserve).toBeUndefined();
  });

  it('paying the card from the savings is still spending', () => {
    let data = addTransaction(reserve('reserve'), { ...dinner, amount: 1_000_000 }, 'e1');
    const after = spend(data);
    data = move(data, 'dp', 'vib', 1_000_000);
    expect(spend(data)).toBe(after);
    expect(topUpNeeds(data)[0].short).toBe(1_000_000);
  });
});
