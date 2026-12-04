import { describe, expect, it } from 'vitest';
import {
  activeSources,
  addSource,
  baseName,
  isSpendable,
  removeSource,
  restoreSource,
  updateSource,
} from './sources';
import { ValidationError } from './errors';
import { createDefaultData } from './storage';
import type { AppData } from './types';

function withExpenseOn(data: AppData, sourceId: string): AppData {
  return {
    ...data,
    transactions: [
      {
        id: 't1',
        type: 'expense',
        amount: 30000,
        date: '2026-11-27',
        categoryId: 'food',
        sourceId,
        note: '',
      },
    ],
  };
}

describe('addSource', () => {
  it('adds a trimmed source', () => {
    const data = addSource(createDefaultData(), { name: '  Thẻ VIB ', kind: 'credit_card', openingBalance: 0 }, 'vib');
    expect(data.sources.at(-1)).toEqual({ id: 'vib', name: 'Thẻ VIB', kind: 'credit_card', openingBalance: 0 });
  });

  it('rejects empty names', () => {
    expect(() => addSource(createDefaultData(), { name: '   ', kind: 'cash', openingBalance: 0 })).toThrow(ValidationError);
  });

  it('rejects duplicate names ignoring case', () => {
    expect(() => addSource(createDefaultData(), { name: 'tiền mặt', kind: 'cash', openingBalance: 0 })).toThrow(
      ValidationError,
    );
  });
});

describe('spendable flag', () => {
  it('defaults by kind and stores only overrides', () => {
    expect(isSpendable({ kind: 'bank' })).toBe(true);
    expect(isSpendable({ kind: 'savings' })).toBe(false);
    let data = addSource(createDefaultData(), { name: 'Dự phòng', kind: 'bank', openingBalance: 0, spendable: false }, 'r');
    expect(data.sources.at(-1)).toMatchObject({ spendable: false });
    data = updateSource(data, 'r', { name: 'Dự phòng', kind: 'bank', openingBalance: 0, spendable: true });
    expect(data.sources.at(-1)).not.toHaveProperty('spendable');
  });

  it('finds the base name of split accounts', () => {
    expect(baseName('VCB – Dự phòng')).toBe('VCB');
    expect(baseName('VCB - Dự phòng')).toBe('VCB');
    expect(baseName('MoMo')).toBe('MoMo');
  });
});

describe('updateSource', () => {
  it('renames and changes kind', () => {
    const data = updateSource(createDefaultData(), 'bank', { name: 'VCB', kind: 'bank', openingBalance: 0 });
    expect(data.sources.find((s) => s.id === 'bank')?.name).toBe('VCB');
  });

  it('allows keeping its own name', () => {
    expect(() =>
      updateSource(createDefaultData(), 'cash', { name: 'Tiền mặt', kind: 'cash', openingBalance: 0 }),
    ).not.toThrow();
  });
});

describe('removeSource', () => {
  it('deletes a source with no transactions', () => {
    const { data, outcome } = removeSource(createDefaultData(), 'bank');
    expect(outcome).toBe('deleted');
    expect(data.sources.map((s) => s.id)).toEqual(['cash']);
  });

  it('archives a source that transactions still use', () => {
    const { data, outcome } = removeSource(withExpenseOn(createDefaultData(), 'bank'), 'bank');
    expect(outcome).toBe('archived');
    expect(data.sources.find((s) => s.id === 'bank')?.archived).toBe(true);
    expect(activeSources(data).map((s) => s.id)).toEqual(['cash']);
  });

  it('refuses to remove the last active source', () => {
    const { data } = removeSource(createDefaultData(), 'bank');
    expect(() => removeSource(data, 'cash')).toThrow(ValidationError);
  });
});

describe('restoreSource', () => {
  it('brings an archived source back', () => {
    const { data } = removeSource(withExpenseOn(createDefaultData(), 'bank'), 'bank');
    expect(activeSources(restoreSource(data, 'bank'))).toHaveLength(2);
  });

  it('refuses when an active source already has the same name', () => {
    const { data } = removeSource(withExpenseOn(createDefaultData(), 'bank'), 'bank');
    const clash = addSource(data, { name: 'Ngân hàng', kind: 'bank', openingBalance: 0 });
    expect(() => restoreSource(clash, 'bank')).toThrow(ValidationError);
  });
});
