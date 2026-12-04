import { describe, expect, it } from 'vitest';
import { filterTransactions, normalizeText, sumByType } from './filters';
import { addSource } from './sources';
import { createDefaultData } from './storage';
import { addTransaction, type TransactionInput } from './transactions';
import type { AppData } from './types';

const base = { note: '', sourceId: 'cash', date: '2026-11-20' };

function setup(): AppData {
  let data = addSource(createDefaultData(), { name: 'MoMo', kind: 'ewallet', openingBalance: 0 }, 'momo');
  const add = (id: string, input: Partial<TransactionInput>) => {
    data = addTransaction(
      data,
      { type: 'expense', amount: 10_000, categoryId: 'food', ...base, ...input } as TransactionInput,
      id,
    );
  };
  add('coffee', { categoryId: 'food.coffee', amount: 45_000, note: 'Highlands' });
  add('rent', { categoryId: 'housing.rent', amount: 5_000_000, date: '2026-11-12' });
  add('grab', { categoryId: 'transport.ride_hailing', amount: 60_000, sourceId: 'momo', date: '2026-12-11' });
  add('salary', { type: 'income', categoryId: 'salary', amount: 20_000_000, sourceId: 'bank', date: '2026-11-10' });
  add('topup', { type: 'transfer', categoryId: '', amount: 1_000_000, sourceId: 'bank', toSourceId: 'momo' });
  return data;
}

const ids = (data: AppData, filter: Parameters<typeof filterTransactions>[1]) =>
  filterTransactions(data, filter).map((t) => t.id);

describe('normalizeText', () => {
  it('strips Vietnamese diacritics', () => {
    expect(normalizeText('Cà phê Đường')).toBe('ca phe duong');
  });
});

describe('filterTransactions', () => {
  it('filters by inclusive date range', () => {
    expect(ids(setup(), { range: { start: '2026-11-10', end: '2026-12-09' } })).toEqual([
      'coffee',
      'rent',
      'salary',
      'topup',
    ]);
  });

  it('filters by type', () => {
    expect(ids(setup(), { type: 'income' })).toEqual(['salary']);
  });

  it('matches a top-level category and its subcategories', () => {
    expect(ids(setup(), { categoryId: 'food' })).toEqual(['coffee']);
  });

  it('matches an account on either side of a transfer', () => {
    expect(ids(setup(), { sourceId: 'momo' })).toEqual(['grab', 'topup']);
  });

  it('searches notes, categories and accounts without diacritics', () => {
    expect(ids(setup(), { query: 'highlands' })).toEqual(['coffee']);
    expect(ids(setup(), { query: 'ca phe' })).toEqual(['coffee']);
    expect(ids(setup(), { query: 'an uong' })).toEqual(['coffee']);
    expect(ids(setup(), { query: 'tien nha' })).toEqual(['rent']);
    expect(ids(setup(), { query: 'momo grab' })).toEqual(['grab']);
    expect(ids(setup(), { query: 'chuyen tien' })).toEqual(['topup']);
    expect(ids(setup(), { query: 'phe' })).toEqual(['coffee']);
    expect(ids(setup(), { query: 'taxi' })).toEqual(['grab']);
  });

  it('searches amounts with or without separators', () => {
    expect(ids(setup(), { query: '45.000' })).toEqual(['coffee']);
    expect(ids(setup(), { query: '45000' })).toEqual(['coffee']);
  });

  it('combines conditions', () => {
    expect(ids(setup(), { type: 'expense', sourceId: 'cash', query: 'nha' })).toEqual(['rent']);
  });
});

describe('sumByType', () => {
  it('ignores transfers', () => {
    expect(sumByType(setup().transactions)).toEqual({ income: 20_000_000, expense: 5_105_000 });
  });
});
