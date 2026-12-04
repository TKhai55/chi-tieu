import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import { removeSource } from './sources';
import { createDefaultData } from './storage';
import {
  addTransaction,
  deleteTransaction,
  restoreTransaction,
  groupByDate,
  lastUsed,
  sortNewestFirst,
  updateTransaction,
  type TransactionInput,
} from './transactions';

const lunch: TransactionInput = {
  type: 'expense',
  amount: 50_000,
  date: '2026-11-27',
  categoryId: 'food',
  sourceId: 'cash',
  note: '  Phở  ',
};

describe('addTransaction', () => {
  it('adds a valid transaction with a trimmed note', () => {
    const data = addTransaction(createDefaultData(), lunch, 't1');
    expect(data.transactions).toEqual([{ id: 't1', ...lunch, note: 'Phở' }]);
  });

  it.each([
    ['zero amount', { amount: 0 }],
    ['fractional amount', { amount: 10.5 }],
    ['bad date', { date: '2026-02-30' }],
    ['income category on expense', { categoryId: 'salary' }],
    ['unknown source', { sourceId: 'nope' }],
  ])('rejects %s', (_, patch) => {
    expect(() => addTransaction(createDefaultData(), { ...lunch, ...patch })).toThrow(ValidationError);
  });

  it('accepts income categories for income', () => {
    const data = addTransaction(createDefaultData(), {
      ...lunch,
      type: 'income',
      categoryId: 'salary',
      amount: 20_000_000,
    });
    expect(data.transactions).toHaveLength(1);
  });

  it('rejects an archived source for new transactions', () => {
    let data = addTransaction(createDefaultData(), { ...lunch, sourceId: 'bank' }, 't1');
    data = removeSource(data, 'bank').data;
    expect(() => addTransaction(data, { ...lunch, sourceId: 'bank' })).toThrow(ValidationError);
  });
});

describe('updateTransaction', () => {
  it('replaces fields and keeps the id', () => {
    let data = addTransaction(createDefaultData(), lunch, 't1');
    data = updateTransaction(data, 't1', { ...lunch, amount: 60_000 });
    expect(data.transactions[0]).toMatchObject({ id: 't1', amount: 60_000 });
  });

  it('allows keeping an archived source the transaction already had', () => {
    let data = addTransaction(createDefaultData(), { ...lunch, sourceId: 'bank' }, 't1');
    data = removeSource(data, 'bank').data;
    expect(() =>
      updateTransaction(data, 't1', { ...lunch, sourceId: 'bank', note: 'Bún' }),
    ).not.toThrow();
  });
});

describe('deleteTransaction', () => {
  it('removes by id', () => {
    const data = addTransaction(createDefaultData(), lunch, 't1');
    expect(deleteTransaction(data, 't1').transactions).toEqual([]);
  });
});

describe('restoreTransaction', () => {
  it('puts a deleted transaction back where it was, once', () => {
    let data = createDefaultData();
    data = addTransaction(data, lunch, 'a');
    data = addTransaction(data, lunch, 'b');
    data = addTransaction(data, lunch, 'c');
    const removed = data.transactions[1];
    const afterDelete = deleteTransaction(data, 'b');
    const restored = restoreTransaction(afterDelete, removed, 1);
    expect(restored.transactions.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(restoreTransaction(restored, removed, 1)).toBe(restored);
  });
});

describe('sortNewestFirst and groupByDate', () => {
  it('orders by date desc, then most recently added first, and groups by day', () => {
    let data = createDefaultData();
    data = addTransaction(data, { ...lunch, date: '2026-11-26' }, 'a');
    data = addTransaction(data, { ...lunch, date: '2026-11-27' }, 'b');
    data = addTransaction(data, { ...lunch, date: '2026-11-26' }, 'c');
    const sorted = sortNewestFirst(data.transactions);
    expect(sorted.map((t) => t.id)).toEqual(['b', 'c', 'a']);
    expect(groupByDate(sorted).map((g) => [g.date, g.items.length])).toEqual([
      ['2026-11-27', 1],
      ['2026-11-26', 2],
    ]);
  });
});

describe('lastUsed', () => {
  it('returns the latest category and source for the type', () => {
    let data = createDefaultData();
    data = addTransaction(data, lunch);
    data = addTransaction(data, { ...lunch, categoryId: 'transport', sourceId: 'bank' });
    data = addTransaction(data, { ...lunch, type: 'income', categoryId: 'salary' });
    expect(lastUsed(data, 'expense')).toEqual({ categoryId: 'transport', sourceId: 'bank', toSourceId: '' });
    expect(lastUsed(createDefaultData(), 'expense')).toBeNull();
  });

  it('drops the source if it has been archived', () => {
    let data = addTransaction(createDefaultData(), { ...lunch, sourceId: 'bank' });
    data = removeSource(data, 'bank').data;
    expect(lastUsed(data, 'expense')).toEqual({ categoryId: 'food', sourceId: '', toSourceId: '' });
  });
});

describe('transfers', () => {
  const transfer: TransactionInput = {
    type: 'transfer',
    amount: 2_000_000,
    date: '2026-11-27',
    categoryId: 'food',
    sourceId: 'bank',
    toSourceId: 'cash',
    note: 'Rút ATM',
  };

  it('stores a transfer without a category', () => {
    const data = addTransaction(createDefaultData(), transfer, 't1');
    expect(data.transactions[0]).toMatchObject({ categoryId: '', toSourceId: 'cash' });
  });

  it('rejects a transfer to the same account', () => {
    expect(() =>
      addTransaction(createDefaultData(), { ...transfer, toSourceId: 'bank' }),
    ).toThrow(ValidationError);
  });

  it('rejects a transfer without a destination', () => {
    expect(() =>
      addTransaction(createDefaultData(), { ...transfer, toSourceId: undefined }),
    ).toThrow(ValidationError);
  });

  it('drops toSourceId when an expense is saved', () => {
    const data = addTransaction(createDefaultData(), { ...lunch, toSourceId: 'bank' }, 't1');
    expect(data.transactions[0]).not.toHaveProperty('toSourceId');
  });
});
