import { describe, expect, it } from 'vitest';
import { createDefaultData } from './storage';
import { applyDiff, assignOrders, diffData, fromCloud, fullDiff, isPristine, sameData, stableStringify } from './syncModel';
import { addTransaction, deleteTransaction } from './transactions';
import type { AppData, Transaction } from './types';

const spend = (data: AppData, id: string, amount = 10_000, date = '2026-12-01') =>
  addTransaction(data, { type: 'expense', amount, date, categoryId: 'food', sourceId: 'cash', note: '' }, id);

const t = (id: string) => ({ id }) as Transaction;

describe('stableStringify', () => {
  it('ignores key order and undefined fields', () => {
    expect(stableStringify({ b: 1, a: { d: undefined, c: [1, 2] } })).toBe(stableStringify({ a: { c: [1, 2] }, b: 1 }));
  });
});

describe('assignOrders', () => {
  it('keeps known orders and slots new ones between neighbours', () => {
    const known = new Map([
      ['a', 0],
      ['c', 1],
    ]);
    const orders = assignOrders([t('a'), t('b'), t('c'), t('d')], known);
    expect([...orders.values()]).toEqual([0, 0.5, 1, 2]);
  });

  it('starts at 0 with nothing known', () => {
    expect([...assignOrders([t('x'), t('y')], new Map()).values()]).toEqual([0, 1]);
  });
});

describe('diffData', () => {
  it('writes only what changed', () => {
    const base = spend(createDefaultData(), 'a');
    const { orders } = fullDiff(base);
    let next = spend(base, 'b');
    next = { ...next, settings: { ...next.settings, periodStartDay: 5 } };
    const { diff } = diffData(base, next, orders);
    expect(Object.keys(diff.meta)).toEqual(['settings']);
    expect(diff.upserts.map((u) => [u.id, u.order])).toEqual([['b', 1]]);
    expect(diff.removes).toEqual([]);
    expect(diffData(next, deleteTransaction(next, 'a'), orders).diff.removes).toEqual(['a']);
  });

  it('round-trips through the cloud shape', () => {
    let data = spend(spend(createDefaultData(), 'a', 1, '2026-12-02'), 'b', 2, '2026-12-01');
    data = { ...data, sources: [...data.sources, { id: 'x', name: 'X', kind: 'bank', openingBalance: 5 }] };
    const { diff } = fullDiff(data);
    const back = fromCloud(diff.meta, diff.upserts).data;
    expect(sameData(back, data)).toBe(true);
    expect(back.transactions.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('applyDiff', () => {
  it('puts this device’s early changes on top of the cloud copy', () => {
    const loaded = spend(createDefaultData(), 'a');
    const { orders } = fullDiff(loaded);
    const local = spend(loaded, 'fee');
    const cloud = spend(loaded, 'other-device');
    const merged = applyDiff(cloud, diffData(loaded, local, orders).diff);
    expect(merged.transactions.map((x) => x.id)).toEqual(['a', 'other-device', 'fee']);
  });
});

describe('isPristine', () => {
  it('is true only for untouched starter data', () => {
    expect(isPristine(createDefaultData())).toBe(true);
    expect(isPristine(spend(createDefaultData(), 'a'))).toBe(false);
  });
});
