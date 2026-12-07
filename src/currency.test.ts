import { describe, expect, it } from 'vitest';
import { parseNumber } from './amount';
import { eventCurrency, formatForeign, lastRate, toVND } from './currency';
import { createDefaultData } from './storage';
import { addTransaction } from './transactions';
import type { AppData } from './types';

describe('parseNumber', () => {
  it.each([
    ['12,5', 12.5],
    ['12.50', 12.5],
    ['1.250', 1250],
    ['1,250', 1250],
    ['1.250.000', 1_250_000],
    ['1,250,000', 1_250_000],
    ['1.250,5', 1250.5],
    ['1,250.5', 1250.5],
    ['-45.000 ₫', -45_000],
    ['(45,000)', -45_000],
    ['45000đ', 45_000],
    ['0.500', 0.5],
    ['171,5', 171.5],
    ['25400', 25_400],
  ])('%s -> %d', (text, value) => {
    expect(parseNumber(text)).toBe(value);
  });

  it.each(['', 'abc', '1.2.3', '12,5,1', '1,25.000.5'])('rejects %j', (text) => {
    expect(parseNumber(text)).toBeNull();
  });
});

function withTrip(): AppData {
  const data = createDefaultData();
  return { ...data, events: [{ id: 'jp', name: 'Nhật', startDate: '2026-12-01' }] };
}

describe('foreign amounts', () => {
  const base = { type: 'expense' as const, amount: 0, categoryId: 'food', sourceId: 'cash', note: '' };

  it('records the VND at the rate, rounded', () => {
    const data = addTransaction(withTrip(), { ...base, date: '2026-12-02', foreign: { currency: 'USD', amount: 12.5, rate: 25_401 } });
    const t = data.transactions[0];
    expect(t.amount).toBe(toVND(12.5, 25_401));
    expect(t.amount).toBe(317_513);
    expect(t.foreign).toEqual({ currency: 'USD', amount: 12.5, rate: 25_401 });
  });

  it('rejects an unknown currency or a missing rate', () => {
    expect(() => addTransaction(withTrip(), { ...base, date: '2026-12-02', foreign: { currency: 'XXX', amount: 1, rate: 1 } })).toThrow('Loại tiền');
    expect(() => addTransaction(withTrip(), { ...base, date: '2026-12-02', foreign: { currency: 'USD', amount: 1, rate: 0 } })).toThrow('Tỉ giá');
  });

  it('drops the foreign amount from transfers', () => {
    const data = addTransaction(withTrip(), {
      ...base,
      type: 'transfer',
      amount: 100_000,
      categoryId: '',
      toSourceId: 'bank',
      date: '2026-12-02',
      foreign: { currency: 'USD', amount: 4, rate: 25_000 },
    });
    expect(data.transactions[0].foreign).toBeUndefined();
    expect(data.transactions[0].amount).toBe(100_000);
  });

  it('remembers the last rate per currency and the currency of a trip', () => {
    let data = withTrip();
    data = addTransaction(data, { ...base, date: '2026-12-03', eventId: 'jp', foreign: { currency: 'JPY', amount: 1000, rate: 170 } });
    data = addTransaction(data, { ...base, date: '2026-12-02', foreign: { currency: 'JPY', amount: 1000, rate: 160 } });
    expect(lastRate(data, 'JPY')).toBe(170);
    expect(lastRate(data, 'USD')).toBeUndefined();
    expect(eventCurrency(data, 'jp')).toBe('JPY');
  });

  it('formats in the currency', () => {
    expect(formatForeign({ currency: 'JPY', amount: 1500 })).toMatch(/1\.500/);
    expect(formatForeign({ currency: 'USD', amount: 12.5 })).toMatch(/12,50/);
  });
});
