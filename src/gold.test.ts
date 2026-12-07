import { describe, expect, it } from 'vitest';
import { accountBalances } from './balances';
import { goldValue, parseGoldPrice, updateGoldPrice } from './gold';
import { addSource, updateSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

function setup(): AppData {
  return addSource(createDefaultData(), { name: 'Vàng nhẫn', kind: 'investment', openingBalance: 30_000_000, gold: { chi: 2 } }, 'gold');
}

describe('gold', () => {
  it('reads prices the way boards and people write them', () => {
    expect(parseGoldPrice('152.000.000')).toBe(152_000_000);
    expect(parseGoldPrice('152tr')).toBe(152_000_000);
    expect(parseGoldPrice('152,5 triệu')).toBe(152_500_000);
    expect(parseGoldPrice('152.000')).toBe(152_000_000);
    expect(parseGoldPrice('152.000.000 đ/lượng')).toBe(152_000_000);
    expect(parseGoldPrice('abc')).toBeNull();
    expect(goldValue(2, 152_000_000)).toBe(30_400_000);
    expect(goldValue(0.5, 150_000_000)).toBe(7_500_000);
  });

  it('revalues the account: a first price just sets the balance, later ones record the gain', () => {
    let data = updateGoldPrice(setup(), 'gold', 152_000_000, '2026-12-01');
    expect(accountBalances(data).gold).toBe(30_400_000);
    expect(data.transactions).toHaveLength(0);
    expect(data.sources.find((s) => s.id === 'gold')?.gold).toEqual({ chi: 2, price: 152_000_000, priceDate: '2026-12-01' });

    // Bought 1 more chỉ for 15.3tr, then the price moves.
    data = addTransaction(data, { type: 'transfer', amount: 15_300_000, date: '2026-12-03', categoryId: '', sourceId: 'bank', toSourceId: 'gold', note: '' });
    data = updateSource(data, 'gold', { name: 'Vàng nhẫn', kind: 'investment', openingBalance: 30_400_000, gold: { chi: 3 } });
    expect(data.sources.find((s) => s.id === 'gold')?.gold?.price).toBe(152_000_000);
    data = updateGoldPrice(data, 'gold', 155_000_000, '2026-12-07');
    expect(accountBalances(data).gold).toBe(46_500_000);
    const gain = data.transactions.find((t) => t.type === 'income')!;
    expect(gain).toMatchObject({ amount: 800_000, categoryId: 'interest', sourceId: 'gold' });
  });

  it('only keeps gold on investment accounts', () => {
    const data = addSource(createDefaultData(), { name: 'Sổ', kind: 'savings', openingBalance: 0, gold: { chi: 1 } }, 's');
    expect(data.sources.find((s) => s.id === 's')?.gold).toBeUndefined();
    expect(() => updateGoldPrice(data, 's', 150_000_000, '2026-12-07')).toThrow();
    expect(() => addSource(createDefaultData(), { name: 'V', kind: 'investment', openingBalance: 0, gold: { chi: -1 } })).toThrow();
  });
});
